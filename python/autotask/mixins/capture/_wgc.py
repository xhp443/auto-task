"""Windows Graphics Capture 截图（基于 wgc_python）。

HDR 显示器上的画面由系统转换后以 8 位 BGRA 输出，所以 `Frame.hdr` 为 False。
"""

import ctypes
import time
from collections.abc import Callable
from dataclasses import dataclass

import numpy as np
import win32api
import win32con
import win32gui
from wgc_python import WindowCapture, WindowCaptureMonitor, get_last_error

from ...utils.window import WindowInfo, client_rect, describe, frame_bounds, iter_windows

# 一帧最多等这么久；超时说明窗口没在渲染或已经最小化
_TIMEOUT = 1.0


@dataclass(slots=True)
class _Session:
    """WGC 窗口捕获会话。

    Attributes:
        hwnd: 被捕获窗口的句柄。
        capture: wgc_python 的窗口捕获对象。
    """

    hwnd: int
    capture: WindowCapture


@dataclass(slots=True)
class _Screen:
    """WGC 整屏捕获会话。

    Attributes:
        capture: wgc_python 的显示器捕获对象。
        origin: 显示器左上角的屏幕坐标。
        size: 显示器分辨率。
    """

    capture: WindowCaptureMonitor
    origin: tuple[int, int]
    size: tuple[int, int]


_sessions: dict[int, _Session] = {}
# 整屏捕获会话，复用同一个才能连续快速取帧
_screen: _Screen | None = None


def grab_screen() -> tuple[np.ndarray, tuple[int, int]]:
    """抓主显示器的整屏画面，返回 RGB 画面与画面左上角的屏幕坐标。"""
    last_error = "没有取到画面"

    for _ in range(2):
        session = _screen_session()
        session.capture.resume()

        try:
            bgra = _take_bgra(session.capture, _TIMEOUT)
        finally:
            session.capture.pause()

        if bgra is None:
            last_error = get_last_error() or "没有取到画面"
        else:
            width, height = bgra.shape[1], bgra.shape[0]

            if (width, height) == session.size:
                # BGRA → RGB
                return np.ascontiguousarray(bgra[:, :, 2::-1]), session.origin

            last_error = f"画面尺寸 {width}×{height} 与显示器 {session.size[0]}×{session.size[1]} 不一致"

        _drop_screen()

    raise RuntimeError(f"WGC 整屏截图失败：{last_error}")


def grab(hwnd: int) -> tuple[np.ndarray, tuple[int, int]]:
    """抓指定窗口句柄的客户区，返回 RGB 画面与画面左上角的屏幕坐标。"""
    info = describe(hwnd)

    if not info.title.strip():
        raise RuntimeError(f"窗口 {hwnd} 没有标题，wgc_python 只能按标题 + 类名匹配窗口")

    if win32gui.IsIconic(hwnd):
        raise RuntimeError(f"窗口 {hwnd} 已最小化，WGC 无法截图")

    # 窗口刚改过尺寸时缓存会话里的帧可能还是旧尺寸，重建一次再试
    last_error = "未知错误"

    for _ in range(2):
        session = _session(info)
        bgra = _capture_one(session)

        if bgra is None:
            last_error = f"没有取到画面（{get_last_error() or '窗口可能已最小化或被销毁'}）"
            _drop(hwnd)

            continue

        bounds = frame_bounds(hwnd)
        bounds_width = bounds[2] - bounds[0]
        bounds_height = bounds[3] - bounds[1]

        if bgra.shape[1] == bounds_width and bgra.shape[0] == bounds_height:
            return _cut_client(bgra, hwnd, bounds)

        last_error = f"画面尺寸 {bgra.shape[1]}×{bgra.shape[0]} 与窗口 {bounds_width}×{bounds_height} 不一致"
        _drop(hwnd)

    raise RuntimeError(f"WGC 截图失败：{last_error}")


def close() -> None:
    """释放全部捕获会话。"""
    for hwnd in list(_sessions):
        _drop(hwnd)

    _drop_screen()


class WindowStream:
    """录制视频用的持续窗口捕获：一次创建反复取帧，不会因为窗口没刷新而卡住等待。"""

    def __init__(self, info: WindowInfo) -> None:
        if not info.title.strip():
            raise RuntimeError(f"窗口 {info.handle} 没有标题，wgc_python 只能按标题 + 类名匹配窗口")

        if win32gui.IsIconic(info.handle):
            raise RuntimeError(f"窗口 {info.handle} 已最小化，WGC 无法截图")

        _ensure_first_match(info)

        try:
            self.capture = WindowCapture(
                info.title,
                info.class_name,
                client_area_only=False,
                capture_cursor=False,
            )
        except Exception as error:
            raise RuntimeError(f"无法捕获窗口 {info.handle}（{info.title}）：{error}") from error

        self.capture.resume()

    def take[T](self, process: Callable[[np.ndarray], T], timeout: float) -> T | None:
        """把一帧 BGRA 画面视图交给 `process` 处理；`process` 返回什么就返回什么，超时返回 None。"""
        return _take_processed(self.capture, process, timeout)

    def close(self) -> None:
        self.capture.pause()
        self.capture.close()


class ScreenStream:
    """录制视频用的持续整屏捕获：复用显示器会话并保持运行，连续取帧不用每次重建。"""

    def __init__(self) -> None:
        session = _screen_session()
        session.capture.resume()
        self._session = session
        self.origin = session.origin
        self.size = session.size

    def take[T](self, process: Callable[[np.ndarray], T], timeout: float) -> T | None:
        return _take_processed(self._session.capture, process, timeout)

    def close(self) -> None:
        self._session.capture.pause()


def _desktop_window() -> WindowInfo:
    """找桌面窗口用来定位主显示器；Progman 不可用时退回前台窗口。"""
    for window in iter_windows():
        if window.class_name == "Progman" and window.title:
            return window

    handle = win32gui.GetForegroundWindow()

    if handle:
        return describe(handle)

    raise RuntimeError("找不到可用的桌面窗口，无法定位主显示器")


def _monitor_bounds(handle: int) -> tuple[tuple[int, int], tuple[int, int]]:
    monitor = win32api.MonitorFromWindow(handle, win32con.MONITOR_DEFAULTTONEAREST)
    info = win32api.GetMonitorInfo(monitor)
    left, top, right, bottom = info["Monitor"]

    return (left, top), (right - left, bottom - top)


def _screen_session() -> _Screen:
    global _screen

    if _screen is not None and _screen.capture.is_capturing():
        return _screen

    _drop_screen()
    info = _desktop_window()

    try:
        capture = WindowCaptureMonitor(info.title, info.class_name)
    except Exception as error:
        raise RuntimeError(f"无法捕获显示器（{info.class_name}）：{error}") from error

    origin, size = _monitor_bounds(info.handle)
    _screen = _Screen(capture=capture, origin=origin, size=size)

    return _screen


def _drop_screen() -> None:
    global _screen

    if _screen is not None:
        _screen.capture.close()
        _screen = None


def _bgra_array(pointer: int, width: int, height: int, row_pitch: int) -> np.ndarray:
    """把 wgc_python 映射出来的显存指针包成 BGRA 数组视图。"""
    return np.ndarray(
        (height, width, 4),
        dtype=np.uint8,
        buffer=(ctypes.c_ubyte * (height * row_pitch)).from_address(pointer),
        strides=(row_pitch, 4, 1),
    )


def _take_bgra(capture: WindowCapture | WindowCaptureMonitor, timeout: float) -> np.ndarray | None:
    """等一帧并拷贝成独立的 BGRA 数组；超时返回 None。"""

    def copy(view: np.ndarray) -> np.ndarray:
        return np.ascontiguousarray(view)

    return _take_processed(capture, copy, timeout)


def _take_processed[T](
    capture: WindowCapture | WindowCaptureMonitor,
    process: Callable[[np.ndarray], T],
    timeout: float,
) -> T | None:
    """在已运行的捕获上等一帧，把 BGRA 画面视图交给 `process`；超时返回 None。"""
    deadline = time.perf_counter() + timeout

    while True:
        mapped = capture.get_frame()

        if mapped is not None:
            pointer, width, height, row_pitch = mapped

            if pointer:
                try:
                    return process(_bgra_array(pointer, width, height, row_pitch))
                finally:
                    capture.release_frame()

            capture.release_frame()

        if time.perf_counter() >= deadline:
            return None

        time.sleep(0.002)


def _session(info: WindowInfo) -> _Session:
    session = _sessions.get(info.handle)

    if session is not None and session.capture.is_capturing():
        return session

    _drop(info.handle)
    _ensure_first_match(info)

    try:
        capture = WindowCapture(
            info.title,
            info.class_name,
            client_area_only=False,
            capture_cursor=False,
        )
    except Exception as error:
        raise RuntimeError(f"无法捕获窗口 {info.handle}（{info.title}）：{error}") from error

    session = _Session(hwnd=info.handle, capture=capture)
    _sessions[info.handle] = session

    return session


def _capture_one(session: _Session) -> np.ndarray | None:
    try:
        return session.capture.capture_one(timeout=_TIMEOUT)
    except Exception as error:
        raise RuntimeError(f"WGC 截图失败：{error}") from error


def _drop(hwnd: int) -> None:
    session = _sessions.pop(hwnd, None)

    if session is not None:
        session.capture.close()


def _cut_client(
    bgra: np.ndarray,
    hwnd: int,
    bounds: tuple[int, int, int, int],
) -> tuple[np.ndarray, tuple[int, int]]:
    """按客户区裁掉标题栏与边框，转成 RGB。"""
    left, top, right, bottom = client_rect(hwnd)
    width, height = right - left, bottom - top
    offset_x, offset_y = left - bounds[0], top - bounds[1]

    if offset_x < 0 or offset_y < 0:
        raise RuntimeError(f"WGC 的画面不包含窗口 {hwnd} 的客户区（窗口可能刚被移动）")

    client = bgra[offset_y : offset_y + height, offset_x : offset_x + width]

    if client.shape[0] != height or client.shape[1] != width:
        raise RuntimeError(f"WGC 裁剪客户区越界：窗口 {hwnd} 的客户区 {width}×{height}")

    # BGRA → RGB
    return np.ascontiguousarray(client[:, :, 2::-1]), (left, top)


def _ensure_first_match(info: WindowInfo) -> None:
    """wgc_python 按标题 + 类名从 Z 序取第一个匹配的窗口，同名窗口排在前面会抓错。"""
    title = info.title.rstrip().casefold()
    class_name = info.class_name.rstrip().casefold()

    for candidate in iter_windows():
        if not candidate.title:
            continue
        if candidate.title.rstrip().casefold() != title:
            continue
        if candidate.class_name.rstrip().casefold() != class_name:
            continue

        if candidate.handle != info.handle:
            detail = "在 Z 序更靠前" if candidate.visible else "不可见"

            raise RuntimeError(
                f"同名窗口 {candidate.handle}（{candidate.title}）{detail}，"
                "wgc_python 只能按标题 + 类名匹配；请先把目标窗口切到前台，或把截图方式改成 DXGI"
            )

        return
