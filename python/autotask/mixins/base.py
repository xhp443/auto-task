"""各分类能力的公共基类。"""

from __future__ import annotations

import asyncio
import sys
from datetime import datetime

from desktop_notifier import DesktopNotifier

from ..utils.window import WindowQuery, WindowTarget, handle_of


class ScriptLogger:
    """任务日志输出器，按级别写入标准输出或标准错误。"""

    def __init__(self, owner: ScriptSupport) -> None:
        self._owner = owner

    def debug(self, message: str, notify: bool = False) -> None:
        """写入调试日志，`notify` 为 True 时同时发系统通知。"""
        self._write("debug", message, notify)

    def info(self, message: str, notify: bool = False) -> None:
        """写入普通日志，`notify` 为 True 时同时发系统通知。"""
        self._write("info", message, notify)

    def warning(self, message: str, notify: bool = False) -> None:
        """写入警告日志，`notify` 为 True 时同时发系统通知。"""
        self._write("warning", message, notify)

    def error(self, message: str, notify: bool = False) -> None:
        """写入错误日志，`notify` 为 True 时同时发系统通知。"""
        self._write("error", message, notify)

    def critical(self, message: str, notify: bool = False) -> None:
        """写入严重错误日志，`notify` 为 True 时同时发系统通知。"""
        self._write("critical", message, notify)

    def _write(self, level: str, message: str, notify: bool) -> None:
        stream = sys.stderr if level in {"warning", "error", "critical"} else sys.stdout
        clock = datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]
        print(f"[{clock}] [{level}] {message}", file=stream, flush=True)

        if notify:
            notifier = DesktopNotifier()
            title = getattr(self._owner, "name", "")
            asyncio.run(notifier.send(title=title, message=message))


class ScriptSupport:
    """分类能力共用的基类，统一处理默认目标窗口的解析与缓存。"""

    _window_source: WindowQuery | None = None
    _window_cache: int | None = None
    _logger: ScriptLogger | None = None

    @property
    def logger(self) -> ScriptLogger:
        """脚本日志输出器，可写 debug/info/warning/error/critical 级别日志。"""
        logger = self._logger

        if logger is None:
            logger = ScriptLogger(self)
            self._logger = logger

        return logger

    @property
    def window(self) -> WindowQuery | None:
        """默认目标窗口的查询对象。"""
        return self._window_source

    @window.setter
    def window(self, value: WindowQuery | None) -> None:
        self._window_source = value
        self._window_cache = None

    def _target(self, window: WindowTarget | None) -> int:
        """方法没传窗口时用脚本里设的默认窗口，返回校验过的句柄。"""
        if window is not None:
            return handle_of(window)

        source = self._window_source

        if source is None:
            raise ValueError("没有指定目标窗口：在 Task.__init__ 里传 window（WindowQuery），或调用时传 window")

        cached = self._window_cache
        if cached is not None and _window_alive(cached):
            return cached

        target = source.find_window()

        if target is None:
            raise ValueError("没有找到目标窗口，请确认 WindowQuery 的查找条件")

        self._window_cache = target.handle

        return target.handle


def _window_alive(hwnd: int) -> bool:
    try:
        handle_of(hwnd)
    except ValueError:
        return False

    return True
