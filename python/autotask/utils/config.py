"""全局设置的读取与临时覆盖。"""

from __future__ import annotations

import json
import os
import sys
from collections.abc import Generator
from contextlib import contextmanager
from dataclasses import dataclass, replace
from typing import Literal, TypedDict, Unpack

InputMethod = Literal["post_message", "send_input", "lghub"]
CaptureMethod = Literal["wgc", "dxgi"]

INPUT_METHODS: tuple[InputMethod, ...] = ("post_message", "send_input", "lghub")
CAPTURE_METHODS: tuple[CaptureMethod, ...] = ("wgc", "dxgi")

SETTINGS_ENV = "AUTOTASK_SETTINGS"


@dataclass(frozen=True)
class Settings:
    """全局设置。

    Attributes:
        input_method: 按键与鼠标的触发方式：`post_message` 后台消息、`send_input` 前台注入、`lghub` 罗技 G HUB 虚拟总线驱动。
        capture_method: 截图方式。
    """

    input_method: InputMethod = "post_message"
    capture_method: CaptureMethod = "wgc"

    def __post_init__(self) -> None:
        if self.input_method not in INPUT_METHODS:
            raise ValueError(f"未知的交互方式：{self.input_method}（可选：{'、'.join(INPUT_METHODS)}）")

        if self.capture_method not in CAPTURE_METHODS:
            raise ValueError(f"未知的截图方式：{self.capture_method}（可选：{'、'.join(CAPTURE_METHODS)}）")

    @classmethod
    def from_env(cls) -> Settings:
        """从环境变量读取，缺失或非法的项用默认值。"""
        raw = os.environ.get(SETTINGS_ENV, "")

        if not raw:
            return cls()

        try:
            data = json.loads(raw)
        except json.JSONDecodeError:
            print(f"[warn] 无法解析 {SETTINGS_ENV}，使用默认设置", file=sys.stderr, flush=True)

            return cls()

        if not isinstance(data, dict):
            return cls()

        defaults = cls()
        input_method = data.get("inputMethod")
        capture_method = data.get("captureMethod")

        return cls(
            input_method=input_method if input_method in INPUT_METHODS else defaults.input_method,
            capture_method=capture_method if capture_method in CAPTURE_METHODS else defaults.capture_method,
        )


class SettingsChanges(TypedDict, total=False):
    """`override` 能临时覆盖的字段；没出现的字段保持原值。"""

    input_method: InputMethod
    capture_method: CaptureMethod


_current: Settings | None = None


def current() -> Settings:
    """当前生效的设置，首次访问时读取环境变量。"""
    global _current

    if _current is None:
        _current = Settings.from_env()

    return _current


@contextmanager
def override(**changes: Unpack[SettingsChanges]) -> Generator[Settings]:
    """临时覆盖设置，退出 `with` 后还原。

    只能覆盖 `SettingsChanges` 里列出的字段，其余字段保持原值：

    ```python
    with override(input_method="send_input"):
        ...
    ```
    """
    global _current

    previous = current()
    _current = replace(previous, **changes)

    try:
        yield _current
    finally:
        _current = previous
