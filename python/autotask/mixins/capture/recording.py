"""录制视频用的持续截图会话。

一次性的 `capture_frame` 每帧都要重建捕获对象（WGC 整屏重建一次要 150ms 以上），录视频只有几帧。
这里复用捕获会话并保持捕获运行，取到画面后直接裁剪、缩放成编码要的 BGR。
"""

from __future__ import annotations

from collections.abc import Callable

import cv2
import numpy as np
import win32api
import win32gui

from ...utils.config import CaptureMethod, current
from ...utils.window import WindowInfo, client_rect, describe, frame_bounds, handle_of
from . import _dxgi, _wgc
from .base import _warn_dxgi


class VideoCapture:
    """录视频用的持续截图：打开时取好第一帧，之后反复取最新画面。

    Attributes:
        origin: 画面左上角的屏幕坐标。
        width: 原始画面宽度（屏幕物理像素），导出脚本按它把屏幕坐标换算成比例。
        height: 原始画面高度。
        method: 实际使用的截图方式。
        hdr: 画面是否来自 HDR 源（为 True 时已经做过 tone mapping）。
    """

    def __init__(
        self,
        target: WindowInfo | int | None,
        *,
        max_width: int,
        method: CaptureMethod | None = None,
    ) -> None:
        self.max_width = max_width
        self.method: CaptureMethod = method or current().capture_method
        self.origin = (0, 0)
        self.width = 0
        self.height = 0
        self.hdr = False
        self._last: np.ndarray | None = None
        self._stream: _wgc.ScreenStream | _wgc.WindowStream | None = None
        self._process: Callable[[np.ndarray], np.ndarray | None] | None = None
        self._window: int | None = None
        self._dxgi_point: tuple[int, int] | None = None

        hwnd = None if target is None else handle_of(target)

        if self.method == "dxgi":
            try:
                self._open_dxgi(hwnd)
                return
            except RuntimeError as error:
                # 远程桌面、锁屏等会话里桌面复制不可用，退回 WGC 至少还能录
                _warn_dxgi(str(error))
                self.method = "wgc"

        self._open_wgc(hwnd)

    def grab(self) -> np.ndarray:
        """取最新一帧缩小后的 BGR 画面；没有新画面时返回上一帧。"""
        fresh = self._read(0.0)

        if fresh is not None:
            self._last = fresh

        if self._last is None:
            raise RuntimeError("没有取到画面")

        return self._last

    def close(self) -> None:
        """结束捕获，释放捕获对象。"""
        if self._stream is not None:
            self._stream.close()
            self._stream = None

    def _open_wgc(self, hwnd: int | None) -> None:
        if hwnd is None:
            stream = _wgc.ScreenStream()
            self.origin = stream.origin
            self.width, self.height = stream.size
            self._stream = stream
            self._process = self._screen_frame
        else:
            stream = _wgc.WindowStream(describe(hwnd))
            self._window = hwnd
            self._stream = stream
            self._process = self._window_frame
            box = self._window_box()

            if box is None:
                stream.close()

                raise RuntimeError(f"无法读取窗口 {hwnd} 的客户区")

            self.origin, self.width, self.height = box

        self._last = self._read(1.0)

        if self._last is None:
            self.close()

            raise RuntimeError("没有取到画面")

    def _open_dxgi(self, hwnd: int | None) -> None:
        if hwnd is None:
            width = win32api.GetSystemMetrics(0)
            height = win32api.GetSystemMetrics(1)

            if width <= 0 or height <= 0:
                raise RuntimeError("读不到主显示器的尺寸")

            point = (width // 2, height // 2)
        else:
            left, top, right, bottom = win32gui.GetWindowRect(hwnd)
            point = ((left + right) // 2, (top + bottom) // 2)

        image, origin, hdr = _dxgi.grab(point)
        self._dxgi_point = point
        self.origin = origin
        self.hdr = hdr
        self.height, self.width = image.shape[:2]
        self._last = _shrink_rgb(image, self.max_width)

    def _read(self, timeout: float) -> np.ndarray | None:
        if self._dxgi_point is not None:
            image, origin, hdr = _dxgi.grab(self._dxgi_point, timeout_ms=round(timeout * 1000))
            self.origin = origin
            self.hdr = hdr
            self.height, self.width = image.shape[:2]

            return _shrink_rgb(image, self.max_width)

        if self._stream is None or self._process is None:
            return None

        return self._stream.take(self._process, timeout)

    def _screen_frame(self, bgra: np.ndarray) -> np.ndarray | None:
        """整屏画面尺寸和显示器一致才用，分辨率变了就跳过这一帧。"""
        height, width = bgra.shape[:2]

        if (width, height) != (self.width, self.height):
            return None

        return _shrink_bgr(bgra, self.max_width)

    def _window_frame(self, bgra: np.ndarray) -> np.ndarray | None:
        """按窗口客户区裁剪 WGC 画面；尺寸对不上（窗口正在拖动缩放）就跳过这一帧。"""
        hwnd = self._window

        if hwnd is None:
            return None

        try:
            bounds = frame_bounds(hwnd)
            left, top, right, bottom = client_rect(hwnd)
        except (RuntimeError, win32gui.error):
            return None

        offset_x, offset_y = left - bounds[0], top - bounds[1]
        width, height = right - left, bottom - top

        if offset_x < 0 or offset_y < 0:
            return None

        if bgra.shape[1] != bounds[2] - bounds[0] or bgra.shape[0] != bounds[3] - bounds[1]:
            return None

        client = bgra[offset_y : offset_y + height, offset_x : offset_x + width]

        if client.shape[0] != height or client.shape[1] != width:
            return None

        return _shrink_bgr(client, self.max_width)

    def _window_box(self) -> tuple[tuple[int, int], int, int] | None:
        hwnd = self._window

        if hwnd is None:
            return None

        try:
            left, top, right, bottom = client_rect(hwnd)
        except (RuntimeError, win32gui.error):
            return None

        return (left, top), right - left, bottom - top


def _shrink_bgr(bgra: np.ndarray, max_width: int) -> np.ndarray:
    """BGRA 画面转成 BGR 并缩到 `max_width` 以内，返回连续的 BGR 数组。"""
    image = cv2.cvtColor(bgra, cv2.COLOR_BGRA2BGR)
    height, width = image.shape[:2]

    if width <= max_width:
        return image

    return cv2.resize(image, _scaled(width, height, max_width), interpolation=cv2.INTER_AREA)


def _shrink_rgb(image: np.ndarray, max_width: int) -> np.ndarray:
    """RGB 画面缩到 `max_width` 以内再转成 BGR，返回连续的 BGR 数组。"""
    height, width = image.shape[:2]

    if width > max_width:
        image = cv2.resize(image, _scaled(width, height, max_width), interpolation=cv2.INTER_AREA)

    return cv2.cvtColor(image, cv2.COLOR_RGB2BGR)


def _scaled(width: int, height: int, max_width: int) -> tuple[int, int]:
    return max_width, max(round(height * max_width / width), 1)
