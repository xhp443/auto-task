"""供界面选取坐标 / 区域 / 颜色时调用的截图与录屏辅助命令。

由 Tauri 调用：
- `python -m autotask.cli.picker capture [--target 句柄]`：截一张图，输出一行 JSON。
- `python -m autotask.cli.picker record --output 目录 [--target 句柄]`：持续截图保存 PNG，首帧保存后输出一行画面信息，直到 stdin 收到停止信号或达到最大帧数。
- `python -m autotask.cli.picker video --output 目录 [--target 句柄]`：连续截取画面编码成 `video.mp4`，首帧编码前输出一行画面信息，直到 stdin 收到停止信号或达到最长时长。
"""

import argparse
import base64
import io
import json
import math
import sys
import threading
import time
from pathlib import Path
from typing import Any

import cv2
import imageio_ffmpeg

from ..mixins.capture.base import capture_frame
from ..mixins.capture.recording import VideoCapture

RECORD_INTERVAL = 0.1
RECORD_MAX_FRAMES = 300
VIDEO_FPS = 30
VIDEO_MAX_SECONDS = 300
VIDEO_MAX_WIDTH = 1920


def capture(target: int | None) -> dict[str, object]:
    """按当前设置截取目标窗口或主显示器整屏。"""
    frame = capture_frame(target)
    buffer = io.BytesIO()

    frame.to_pil().save(buffer, format="PNG")

    payload = base64.b64encode(buffer.getvalue()).decode("ascii")

    return {
        "image": f"data:image/png;base64,{payload}",
        "width": frame.width,
        "height": frame.height,
        "originX": frame.origin[0],
        "originY": frame.origin[1],
        "method": frame.source,
        "hdr": frame.hdr,
    }


def frame_path(directory: Path, index: int) -> Path:
    return directory / f"frame-{index:04d}.png"


def record(
    target: int | None,
    output: Path,
    interval: float = RECORD_INTERVAL,
    max_frames: int = RECORD_MAX_FRAMES,
) -> int:
    """连续截取画面保存到目录，直到 stdin 收到任意一行输入或达到最大帧数。"""
    stop = threading.Event()

    def watch_stdin() -> None:
        try:
            for _ in sys.stdin:
                break
        finally:
            stop.set()

    threading.Thread(target=watch_stdin, name="picker-record-stdin", daemon=True).start()

    output.mkdir(parents=True, exist_ok=True)
    frame_count = 0
    metadata: dict[str, object] | None = None
    next_at = time.monotonic()

    while frame_count < max_frames and not stop.is_set():
        frame = capture_frame(target)
        frame.to_pil().save(frame_path(output, frame_count), format="PNG", compress_level=1)
        frame_count += 1

        if metadata is None:
            metadata = {
                "width": frame.width,
                "height": frame.height,
                "originX": frame.origin[0],
                "originY": frame.origin[1],
                "method": frame.source,
                "hdr": frame.hdr,
                "intervalMs": round(interval * 1000),
            }
            print(json.dumps(metadata, ensure_ascii=False), flush=True)

        next_at += interval
        remaining = next_at - time.monotonic()
        if remaining <= 0:
            next_at = time.monotonic()
            continue

        stop.wait(remaining)

    return frame_count


def record_video(
    target: int | None,
    output: Path,
    fps: int = VIDEO_FPS,
    max_seconds: float = VIDEO_MAX_SECONDS,
) -> int:
    """连续截取画面编码成 `video.mp4`，直到 stdin 收到任意一行输入或达到最长时长。

    浏览器只认 H.264 等少数编码，所以用 imageio-ffmpeg 编码 H.264，而不是 OpenCV 自带的 mp4v。
    取画面用持续运行的捕获会话；取帧慢于帧间隔时按实际时间补重复帧，视频时长才能和键鼠事件、真实时间对上。
    """
    stop = threading.Event()

    def watch_stdin() -> None:
        try:
            for _ in sys.stdin:
                break
        finally:
            stop.set()

    threading.Thread(target=watch_stdin, name="picker-video-stdin", daemon=True).start()

    output.mkdir(parents=True, exist_ok=True)
    capture = VideoCapture(target, max_width=VIDEO_MAX_WIDTH)

    writer: Any = None
    written = 0
    last: bytes | None = None
    size: tuple[int, int] | None = None
    began = time.monotonic()
    next_at = began

    try:
        while not stop.is_set() and time.monotonic() - began < max_seconds:
            wait = next_at - time.monotonic()

            if wait > 0 and stop.wait(wait):
                break

            image = capture.grab()
            shape = (image.shape[1], image.shape[0])

            if writer is None:
                size = shape
                writer = imageio_ffmpeg.write_frames(
                    str(output / "video.mp4"),
                    shape,
                    fps=fps,
                    codec="libx264",
                    pix_fmt_in="bgr24",
                    pix_fmt_out="yuv420p",
                    quality=4,
                    macro_block_size=2,
                    ffmpeg_log_level="error",
                    output_params=["-preset", "ultrafast"],
                )

                # 画面可能缩小了，元信息仍记录原始画面尺寸，导出脚本按它把屏幕坐标换算成比例
                metadata = {
                    "width": capture.width,
                    "height": capture.height,
                    "originX": capture.origin[0],
                    "originY": capture.origin[1],
                    "method": capture.method,
                    "hdr": capture.hdr,
                    "fps": fps,
                }
                print(json.dumps(metadata, ensure_ascii=False), flush=True)
                writer.send(None)
            elif size is not None and shape != size:
                # 录制中窗口尺寸变了，编码尺寸固定，缩回第一帧的大小
                image = cv2.resize(image, size, interpolation=cv2.INTER_AREA)

            payload = image.tobytes()
            # 第 k 帧对应 k / fps 时刻：中间补上一帧的重复帧，取帧慢也不会让视频时长缩水
            slot = max(written, math.floor((time.monotonic() - began) * fps))
            while written < slot and last is not None:
                writer.send(last)
                written += 1

            writer.send(payload)
            written += 1
            last = payload

            # 取帧比目标帧率慢时不追帧，直接从当前时间排下一帧
            next_at = max(next_at + 1 / fps, time.monotonic())
    finally:
        capture.close()

        if writer is not None and last is not None:
            due = max(written, math.ceil((time.monotonic() - began) * fps))
            while written < due:
                writer.send(last)
                written += 1
            writer.close()

    return written


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="autotask.cli.picker")
    commands = parser.add_subparsers(dest="command", required=True)

    capture_command = commands.add_parser("capture")
    capture_command.add_argument("--target", type=int, default=None)

    record_command = commands.add_parser("record")
    record_command.add_argument("--target", type=int, default=None)
    record_command.add_argument("--output", type=Path, required=True)
    record_command.add_argument("--interval-ms", type=int, default=round(RECORD_INTERVAL * 1000))
    record_command.add_argument("--max-frames", type=int, default=RECORD_MAX_FRAMES)

    video_command = commands.add_parser("video")
    video_command.add_argument("--target", type=int, default=None)
    video_command.add_argument("--output", type=Path, required=True)
    video_command.add_argument("--fps", type=int, default=VIDEO_FPS)
    video_command.add_argument("--max-seconds", type=int, default=VIDEO_MAX_SECONDS)

    args = parser.parse_args(argv)

    try:
        if args.command == "capture":
            print(json.dumps(capture(args.target), ensure_ascii=False), flush=True)
            return 0

        if args.command == "record":
            record(args.target, args.output, max(args.interval_ms, 1) / 1000, max(args.max_frames, 1))
            return 0

        if args.command == "video":
            record_video(args.target, args.output, max(args.fps, 1), max(args.max_seconds, 1))
            return 0
    except Exception as error:  # noqa: BLE001 - 把失败原因原样交给调用方
        print(str(error), file=sys.stderr, flush=True)
        return 1

    return 2


if __name__ == "__main__":
    raise SystemExit(main())
