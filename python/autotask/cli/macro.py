"""供录制页面调用的键鼠操作回放命令。

由 Tauri 以 `python -m autotask.cli.macro play --events 文件 --target 句柄 --origin-x ... --width ...` 调用，
按事件里的时间线把录制的按键、鼠标与滚轮操作重新发送到目标窗口，直到播放结束、达到时限或 stdin 收到停止信号。
"""

import argparse
import json
import sys
import threading
import time
from pathlib import Path
from typing import Any

from ..mixins.keyboard.base import _keyboard
from ..mixins.mouse.base import _mouse

_BUTTONS = frozenset({"left", "middle", "right"})


def _ratio(value: float, origin: float, size: float) -> float:
    if size <= 0:
        return 0.5

    return min(max((value - origin) / size, 0.0), 1.0)


def _event_number(event: dict[str, Any], key: str, default: float = 0.0) -> float:
    value = event.get(key)

    return default if not isinstance(value, (int, float)) else float(value)


def play(
    events_path: Path,
    target: int,
    origin_x: float,
    origin_y: float,
    width: float,
    height: float,
) -> None:
    """按事件时间线回放键鼠操作。"""
    raw = json.loads(events_path.read_text(encoding="utf-8"))

    if not isinstance(raw, list):
        raise TypeError("事件文件格式不正确")

    mouse = _mouse(target)
    keyboard = _keyboard(target)
    stop = threading.Event()

    def watch_stdin() -> None:
        try:
            for _ in sys.stdin:
                break
        finally:
            stop.set()

    threading.Thread(target=watch_stdin, name="macro-play-stdin", daemon=True).start()

    began = time.monotonic()

    for item in raw:
        if not isinstance(item, dict):
            continue

        time_ms = _event_number(item, "timeMs")
        delay = began + time_ms / 1000 - time.monotonic()

        if delay > 0 and stop.wait(delay):
            return

        if stop.is_set():
            return

        kind = item.get("kind")

        if kind in {"keyDown", "keyUp"}:
            key = item.get("key")

            if not isinstance(key, str) or not key:
                continue

            if kind == "keyDown":
                keyboard.key_down(key)
            else:
                keyboard.key_up(key)

            continue

        if kind == "mouseDown":
            button = item.get("button")

            if button not in _BUTTONS:
                continue

            mouse.mouse_down(
                _ratio(_event_number(item, "x"), origin_x, width),
                _ratio(_event_number(item, "y"), origin_y, height),
                button,
            )
            continue

        if kind == "mouseUp":
            button = item.get("button")

            if button not in _BUTTONS:
                continue

            mouse.mouse_up(
                _ratio(_event_number(item, "x"), origin_x, width),
                _ratio(_event_number(item, "y"), origin_y, height),
                button,
            )
            continue

        if kind == "wheel":
            delta = _event_number(item, "wheel")
            count = round(-delta / 120) or (-1 if delta > 0 else 1)
            mouse.scroll(
                _ratio(_event_number(item, "x"), origin_x, width),
                _ratio(_event_number(item, "y"), origin_y, height),
                count,
            )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="autotask.cli.macro")
    commands = parser.add_subparsers(dest="command", required=True)

    play_command = commands.add_parser("play")
    play_command.add_argument("--events", type=Path, required=True)
    play_command.add_argument("--target", type=int, required=True)
    play_command.add_argument("--origin-x", type=float, default=0.0)
    play_command.add_argument("--origin-y", type=float, default=0.0)
    play_command.add_argument("--width", type=float, default=0.0)
    play_command.add_argument("--height", type=float, default=0.0)

    args = parser.parse_args(argv)

    try:
        if args.command == "play":
            play(args.events, args.target, args.origin_x, args.origin_y, args.width, args.height)
            return 0
    except Exception as error:  # noqa: BLE001 - 把失败原因原样交给调用方
        print(str(error), file=sys.stderr, flush=True)
        return 1

    return 2


if __name__ == "__main__":
    raise SystemExit(main())
