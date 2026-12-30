"""屏幕遮罩能力。"""

import atexit
import ctypes
import sys
import threading
import time
from ctypes import wintypes
from typing import Literal

import cv2
import numpy as np

from ..utils.geometry import Region
from ..utils.window import WindowInfo
from .base import ScriptSupport
from .capture import _wgc

MaskMode = Literal["window", "screen"]

# 窗口样式与消息
_WS_POPUP = 0x80000000
_WS_EX_LAYERED = 0x00080000
_WS_EX_TRANSPARENT = 0x00000020
_WS_EX_TOPMOST = 0x00000008
_WS_EX_TOOLWINDOW = 0x00000080
_WS_EX_NOACTIVATE = 0x08000000
_SW_HIDE = 0
_SW_SHOWNOACTIVATE = 4
_WM_DESTROY = 0x0002
_WM_CLOSE = 0x0010
_WM_QUIT = 0x0012
_WM_NCHITTEST = 0x0084
_WM_ERASEBKGND = 0x0014
_PM_REMOVE = 0x0001
_HTTRANSPARENT = -1
_REFRESH_INTERVAL_SECONDS = 0.033
_IDC_ARROW = 32512
_ERROR_CLASS_ALREADY_EXISTS = 1410
_SM_XVIRTUALSCREEN = 76
_SM_YVIRTUALSCREEN = 77
_SM_CXVIRTUALSCREEN = 78
_SM_CYVIRTUALSCREEN = 79

# UpdateLayeredWindow / DIB
_ULW_ALPHA = 0x00000002
_AC_SRC_OVER = 0x00
_AC_SRC_ALPHA = 0x01
_DIB_RGB_COLORS = 0
_BI_RGB = 0

# Windows 背景模糊（SetWindowCompositionAttribute），屏幕遮罩使用系统实时模糊
_WCA_ACCENT_POLICY = 19
_ACCENT_ENABLE_BLURBEHIND = 3
_ACCENT_ENABLE_ACRYLICBLURBEHIND = 4
_WINDOWS_11_BUILD = 22000
_TRANSPARENT_PIXEL = b"\0\0\0\0"

_CLASS_NAME = "AutoTaskBlurMask"

_user32 = ctypes.WinDLL("user32", use_last_error=True)
_gdi32 = ctypes.WinDLL("gdi32", use_last_error=True)
_kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)


class _BITMAPINFOHEADER(ctypes.Structure):
    _fields_ = [
        ("biSize", wintypes.DWORD),
        ("biWidth", wintypes.LONG),
        ("biHeight", wintypes.LONG),
        ("biPlanes", wintypes.WORD),
        ("biBitCount", wintypes.WORD),
        ("biCompression", wintypes.DWORD),
        ("biSizeImage", wintypes.DWORD),
        ("biXPelsPerMeter", wintypes.LONG),
        ("biYPelsPerMeter", wintypes.LONG),
        ("biClrUsed", wintypes.DWORD),
        ("biClrImportant", wintypes.DWORD),
    ]


class _BITMAPINFO(ctypes.Structure):
    _fields_ = [
        ("bmiHeader", _BITMAPINFOHEADER),
        ("bmiColors", wintypes.DWORD * 3),
    ]


class _BLENDFUNCTION(ctypes.Structure):
    _fields_ = [
        ("BlendOp", ctypes.c_ubyte),
        ("BlendFlags", ctypes.c_ubyte),
        ("SourceConstantAlpha", ctypes.c_ubyte),
        ("AlphaFormat", ctypes.c_ubyte),
    ]


class _ACCENT_POLICY(ctypes.Structure):
    _fields_ = [
        ("AccentState", wintypes.DWORD),
        ("AccentFlags", wintypes.DWORD),
        ("GradientColor", wintypes.DWORD),
        ("AnimationId", wintypes.DWORD),
    ]


class _WINDOWCOMPOSITIONATTRIBDATA(ctypes.Structure):
    _fields_ = [
        ("Attribute", wintypes.DWORD),
        ("pvData", ctypes.c_void_p),
        ("cbData", ctypes.c_size_t),
    ]


_WNDPROC = ctypes.WINFUNCTYPE(wintypes.LPARAM, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)


class _WNDCLASSEXW(ctypes.Structure):
    _fields_ = [
        ("cbSize", wintypes.UINT),
        ("style", wintypes.UINT),
        ("lpfnWndProc", _WNDPROC),
        ("cbClsExtra", ctypes.c_int),
        ("cbWndExtra", ctypes.c_int),
        ("hInstance", wintypes.HINSTANCE),
        ("hIcon", wintypes.HICON),
        ("hCursor", wintypes.HANDLE),
        ("hbrBackground", wintypes.HBRUSH),
        ("lpszMenuName", wintypes.LPCWSTR),
        ("lpszClassName", wintypes.LPCWSTR),
        ("hIconSm", wintypes.HICON),
    ]


_kernel32.GetModuleHandleW.argtypes = [wintypes.LPCWSTR]
_kernel32.GetModuleHandleW.restype = wintypes.HMODULE

_user32.RegisterClassExW.argtypes = [ctypes.POINTER(_WNDCLASSEXW)]
_user32.RegisterClassExW.restype = wintypes.ATOM
_user32.CreateWindowExW.argtypes = [
    wintypes.DWORD,
    wintypes.LPCWSTR,
    wintypes.LPCWSTR,
    wintypes.DWORD,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    wintypes.HWND,
    wintypes.HMENU,
    wintypes.HINSTANCE,
    wintypes.LPVOID,
]
_user32.CreateWindowExW.restype = wintypes.HWND
_user32.DefWindowProcW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
_user32.DefWindowProcW.restype = wintypes.LPARAM
_user32.DestroyWindow.argtypes = [wintypes.HWND]
_user32.DestroyWindow.restype = wintypes.BOOL
_user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
_user32.ShowWindow.restype = wintypes.BOOL
_user32.PeekMessageW.argtypes = [
    ctypes.POINTER(wintypes.MSG),
    wintypes.HWND,
    wintypes.UINT,
    wintypes.UINT,
    wintypes.UINT,
]
_user32.PeekMessageW.restype = wintypes.BOOL
_user32.TranslateMessage.argtypes = [ctypes.POINTER(wintypes.MSG)]
_user32.TranslateMessage.restype = wintypes.BOOL
_user32.DispatchMessageW.argtypes = [ctypes.POINTER(wintypes.MSG)]
_user32.DispatchMessageW.restype = wintypes.LPARAM
_user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
_user32.PostMessageW.restype = wintypes.BOOL
_user32.PostQuitMessage.argtypes = [ctypes.c_int]
_user32.PostQuitMessage.restype = None
_user32.UpdateLayeredWindow.argtypes = [
    wintypes.HWND,
    wintypes.HDC,
    ctypes.POINTER(wintypes.POINT),
    ctypes.POINTER(wintypes.SIZE),
    wintypes.HDC,
    ctypes.POINTER(wintypes.POINT),
    wintypes.DWORD,
    ctypes.POINTER(_BLENDFUNCTION),
    wintypes.DWORD,
]
_user32.UpdateLayeredWindow.restype = wintypes.BOOL
_user32.GetDC.argtypes = [wintypes.HWND]
_user32.GetDC.restype = wintypes.HDC
_user32.ReleaseDC.argtypes = [wintypes.HWND, wintypes.HDC]
_user32.ReleaseDC.restype = ctypes.c_int
_user32.LoadCursorW.argtypes = [wintypes.HINSTANCE, ctypes.c_void_p]
_user32.LoadCursorW.restype = wintypes.HANDLE
_user32.IsWindow.argtypes = [wintypes.HWND]
_user32.IsWindow.restype = wintypes.BOOL
_user32.GetForegroundWindow.argtypes = []
_user32.GetForegroundWindow.restype = wintypes.HWND
_user32.GetSystemMetrics.argtypes = [ctypes.c_int]
_user32.GetSystemMetrics.restype = ctypes.c_int

_gdi32.CreateCompatibleDC.argtypes = [wintypes.HDC]
_gdi32.CreateCompatibleDC.restype = wintypes.HDC
_gdi32.CreateDIBSection.argtypes = [
    wintypes.HDC,
    ctypes.POINTER(_BITMAPINFO),
    wintypes.UINT,
    ctypes.POINTER(ctypes.c_void_p),
    wintypes.HANDLE,
    wintypes.DWORD,
]
_gdi32.CreateDIBSection.restype = wintypes.HBITMAP
_gdi32.SelectObject.argtypes = [wintypes.HDC, wintypes.HGDIOBJ]
_gdi32.SelectObject.restype = wintypes.HGDIOBJ
_gdi32.DeleteObject.argtypes = [wintypes.HGDIOBJ]
_gdi32.DeleteObject.restype = wintypes.BOOL
_gdi32.DeleteDC.argtypes = [wintypes.HDC]
_gdi32.DeleteDC.restype = wintypes.BOOL

# 遮罩窗口句柄 -> (模式, 目标窗口句柄, 区域, 模糊半径)
_overlay_specs: dict[int, tuple[MaskMode, int | None, Region, float]] = {}
_overlay_visible: set[int] = set()
_refresh_warned: set[int] = set()
_overlays_lock = threading.Lock()
_class_lock = threading.Lock()
_class_registered = False


def _window_proc(hwnd: int, message: int, wparam: int, lparam: int) -> int:
    if message == _WM_NCHITTEST:
        return _HTTRANSPARENT

    if message == _WM_ERASEBKGND:
        return 1

    if message == _WM_CLOSE:
        _user32.DestroyWindow(hwnd)
        return 0

    if message == _WM_DESTROY:
        with _overlays_lock:
            _overlay_specs.pop(int(hwnd), None)
            _overlay_visible.discard(int(hwnd))
            _refresh_warned.discard(int(hwnd))
        _user32.PostQuitMessage(0)
        return 0

    return _user32.DefWindowProcW(hwnd, message, wparam, lparam)


_window_proc_ref = _WNDPROC(_window_proc)


def _format_error(error: int) -> str:
    if not error:
        return "未知错误"
    return ctypes.FormatError(error).strip()


def _register_class() -> None:
    global _class_registered

    if _class_registered:
        return

    with _class_lock:
        if _class_registered:
            return

        instance = _kernel32.GetModuleHandleW(None)
        if not instance:
            raise RuntimeError(f"无法获取模块句柄：{_format_error(ctypes.get_last_error())}")

        window_class = _WNDCLASSEXW()
        window_class.cbSize = ctypes.sizeof(_WNDCLASSEXW)
        window_class.lpfnWndProc = _window_proc_ref
        window_class.hInstance = instance
        window_class.hCursor = _user32.LoadCursorW(None, ctypes.c_void_p(_IDC_ARROW))
        window_class.lpszClassName = _CLASS_NAME

        if not _user32.RegisterClassExW(ctypes.byref(window_class)):
            error = ctypes.get_last_error()
            if error != _ERROR_CLASS_ALREADY_EXISTS:
                raise RuntimeError(f"无法注册遮罩窗口：{_format_error(error)}")

        _class_registered = True


def _enable_blur_behind(hwnd: int) -> bool:
    set_attribute = getattr(_user32, "SetWindowCompositionAttribute", None)
    if set_attribute is None:
        return False

    set_attribute.argtypes = [wintypes.HWND, ctypes.POINTER(_WINDOWCOMPOSITIONATTRIBDATA)]
    set_attribute.restype = wintypes.BOOL

    if sys.getwindowsversion().build >= _WINDOWS_11_BUILD:
        accent = _ACCENT_POLICY(_ACCENT_ENABLE_ACRYLICBLURBEHIND, 0, 0x01000000, 0)
    else:
        accent = _ACCENT_POLICY(_ACCENT_ENABLE_BLURBEHIND, 0, 0, 0)

    data = _WINDOWCOMPOSITIONATTRIBDATA(
        _WCA_ACCENT_POLICY,
        ctypes.cast(ctypes.pointer(accent), ctypes.c_void_p),
        ctypes.sizeof(accent),
    )

    return bool(set_attribute(hwnd, ctypes.byref(data)))


def _validate_region(region: Region) -> None:
    x, y, width, height = region
    if not all(np.isfinite(value) for value in (x, y, width, height)):
        raise ValueError(f"遮罩区域必须是有限数值：{x}, {y} {width}×{height}")
    if x < 0 or y < 0 or x > 1 or y > 1:
        raise ValueError(f"遮罩区域坐标应在 0~1 之间：{x}, {y}")
    if width <= 0 or height <= 0:
        raise ValueError(f"遮罩区域尺寸必须大于 0：{width}×{height}")
    if x + width > 1 + 1e-9 or y + height > 1 + 1e-9:
        raise ValueError(f"遮罩区域超出范围：{x}, {y} {width}×{height}")


def _ratio_to_pixels(region: Region, total_width: int, total_height: int) -> tuple[int, int, int, int]:
    x, y, width, height = region
    pixel_width = max(1, min(total_width, round(width * total_width)))
    pixel_height = max(1, min(total_height, round(height * total_height)))
    pixel_x = min(max(round(x * total_width), 0), max(total_width - pixel_width, 0))
    pixel_y = min(max(round(y * total_height), 0), max(total_height - pixel_height, 0))

    return pixel_x, pixel_y, pixel_width, pixel_height


def _screen_bounds() -> tuple[int, int, int, int]:
    left = _user32.GetSystemMetrics(_SM_XVIRTUALSCREEN)
    top = _user32.GetSystemMetrics(_SM_YVIRTUALSCREEN)
    width = _user32.GetSystemMetrics(_SM_CXVIRTUALSCREEN)
    height = _user32.GetSystemMetrics(_SM_CYVIRTUALSCREEN)

    if width <= 0 or height <= 0:
        raise RuntimeError("无法获取屏幕尺寸")

    return left, top, width, height


def _blurred_window_pixels(handle: int, region: Region, radius: float) -> tuple[int, int, int, int, bytes]:
    image, origin, _hdr_frame = _wgc.grab(handle)
    window_height, window_width = image.shape[:2]
    x, y, width, height = _ratio_to_pixels(region, window_width, window_height)

    image = image[y : y + height, x : x + width]
    origin = (origin[0] + x, origin[1] + y)

    if radius > 0:
        image = cv2.GaussianBlur(image, (0, 0), sigmaX=radius)

    bgra = np.empty((height, width, 4), dtype=np.uint8)
    bgra[..., 0] = image[..., 2]
    bgra[..., 1] = image[..., 1]
    bgra[..., 2] = image[..., 0]
    bgra[..., 3] = 255

    return origin[0], origin[1], width, height, np.ascontiguousarray(bgra).tobytes()


def _update_layered_window(
    hwnd: int,
    x: int,
    y: int,
    width: int,
    height: int,
    pixels: bytes,
    bitmap_width: int,
    bitmap_height: int,
) -> None:
    memory_dc = _gdi32.CreateCompatibleDC(None)
    if not memory_dc:
        raise RuntimeError(f"无法创建遮罩内存 DC：{_format_error(ctypes.get_last_error())}")

    info = _BITMAPINFO()
    info.bmiHeader.biSize = ctypes.sizeof(_BITMAPINFOHEADER)
    info.bmiHeader.biWidth = bitmap_width
    # 负高度表示自上而下存储，第一行就是画面顶部
    info.bmiHeader.biHeight = -bitmap_height
    info.bmiHeader.biPlanes = 1
    info.bmiHeader.biBitCount = 32
    info.bmiHeader.biCompression = _BI_RGB

    bits = ctypes.c_void_p()
    bitmap = _gdi32.CreateDIBSection(memory_dc, ctypes.byref(info), _DIB_RGB_COLORS, ctypes.byref(bits), None, 0)
    address = bits.value
    if not bitmap or not address:
        _gdi32.DeleteDC(memory_dc)
        raise RuntimeError(f"无法创建遮罩位图：{_format_error(ctypes.get_last_error())}")

    previous = _gdi32.SelectObject(memory_dc, bitmap)
    pixels_buffer = (ctypes.c_char * len(pixels)).from_buffer_copy(pixels)
    ctypes.memmove(address, pixels_buffer, len(pixels))

    screen_dc = _user32.GetDC(None)
    try:
        if not screen_dc:
            raise RuntimeError(f"无法获取屏幕 DC：{_format_error(ctypes.get_last_error())}")

        dest = wintypes.POINT(x, y)
        size = wintypes.SIZE(width, height)
        source = wintypes.POINT(0, 0)
        blend = _BLENDFUNCTION(_AC_SRC_OVER, 0, 255, _AC_SRC_ALPHA)

        if not _user32.UpdateLayeredWindow(
            hwnd,
            screen_dc,
            ctypes.byref(dest),
            ctypes.byref(size),
            memory_dc,
            ctypes.byref(source),
            0,
            ctypes.byref(blend),
            _ULW_ALPHA,
        ):
            raise RuntimeError(f"无法显示模糊遮罩：{_format_error(ctypes.get_last_error())}")
    finally:
        if screen_dc:
            _user32.ReleaseDC(None, screen_dc)
        _gdi32.SelectObject(memory_dc, previous)
        _gdi32.DeleteObject(bitmap)
        _gdi32.DeleteDC(memory_dc)


def _foreground_handle() -> int:
    hwnd = _user32.GetForegroundWindow()

    return int(hwnd) if hwnd else 0


def _set_overlay_visible(hwnd: int, visible: bool) -> None:
    key = int(hwnd)

    with _overlays_lock:
        current = key in _overlay_visible
        if visible == current:
            return
        if visible:
            _overlay_visible.add(key)
        else:
            _overlay_visible.discard(key)

    _user32.ShowWindow(hwnd, _SW_SHOWNOACTIVATE if visible else _SW_HIDE)


def _refresh_overlay(hwnd: int) -> None:
    with _overlays_lock:
        spec = _overlay_specs.get(int(hwnd))
    if spec is None:
        return

    mode, handle, region, radius = spec

    if mode != "window" or handle is None:
        return

    if _foreground_handle() != handle:
        _set_overlay_visible(hwnd, False)

        return

    try:
        x, y, width, height, pixels = _blurred_window_pixels(handle, region, radius)
        _update_layered_window(hwnd, x, y, width, height, pixels, width, height)
    except Exception as error:  # noqa: BLE001 - 单帧抓取失败时继续显示上一帧
        key = int(hwnd)

        with _overlays_lock:
            first = key not in _refresh_warned
            _refresh_warned.add(key)

        if first:
            print(f"[warn] 模糊遮罩刷新失败：{error}", file=sys.stderr, flush=True)

        return

    _set_overlay_visible(hwnd, True)


def _create_mask_window(instance: int, x: int, y: int, width: int, height: int) -> int:
    hwnd = _user32.CreateWindowExW(
        _WS_EX_LAYERED | _WS_EX_TRANSPARENT | _WS_EX_TOPMOST | _WS_EX_TOOLWINDOW | _WS_EX_NOACTIVATE,
        _CLASS_NAME,
        "AutoTaskBlurMask",
        _WS_POPUP,
        x,
        y,
        width,
        height,
        None,
        None,
        instance,
        None,
    )
    if not hwnd:
        raise RuntimeError(f"无法创建模糊遮罩窗口：{_format_error(ctypes.get_last_error())}")

    return int(hwnd)


def _run_overlay(
    mode: MaskMode,
    handle: int | None,
    region: Region,
    radius: float,
    duration: float,
    ready: threading.Event,
    errors: list[Exception],
) -> None:
    hwnd: int | None = None

    try:
        _register_class()
        instance = _kernel32.GetModuleHandleW(None)

        if mode == "window":
            if handle is None:
                raise ValueError("窗口遮罩需要指定目标窗口")

            x, y, width, height, pixels = _blurred_window_pixels(handle, region, radius)
            hwnd = _create_mask_window(instance, x, y, width, height)

            with _overlays_lock:
                _overlay_specs[hwnd] = (mode, handle, region, radius)

            _update_layered_window(hwnd, x, y, width, height, pixels, width, height)
            _set_overlay_visible(hwnd, _foreground_handle() == handle)
        else:
            left, top, screen_width, screen_height = _screen_bounds()
            pixel_x, pixel_y, width, height = _ratio_to_pixels(region, screen_width, screen_height)
            x = left + pixel_x
            y = top + pixel_y
            hwnd = _create_mask_window(instance, x, y, width, height)

            with _overlays_lock:
                _overlay_specs[hwnd] = (mode, None, region, radius)

            if not _enable_blur_behind(hwnd):
                raise RuntimeError("当前系统不支持背景模糊，无法显示屏幕遮罩")

            _update_layered_window(hwnd, x, y, width, height, _TRANSPARENT_PIXEL, 1, 1)
            _set_overlay_visible(hwnd, True)
    except Exception as error:  # noqa: BLE001 - 线程里的错误要交回调用方
        errors.append(error)
        if hwnd:
            with _overlays_lock:
                _overlay_specs.pop(int(hwnd), None)
            _user32.DestroyWindow(hwnd)
        ready.set()
        return

    ready.set()

    deadline = time.monotonic() + duration if duration > 0 else None
    next_refresh = time.monotonic() + _REFRESH_INTERVAL_SECONDS
    message = wintypes.MSG()

    try:
        while True:
            while _user32.PeekMessageW(ctypes.byref(message), None, 0, 0, _PM_REMOVE):
                if message.message == _WM_QUIT:
                    return
                _user32.TranslateMessage(ctypes.byref(message))
                _user32.DispatchMessageW(ctypes.byref(message))

            now = time.monotonic()

            if deadline is not None and now >= deadline:
                _user32.DestroyWindow(hwnd)
                return

            if now >= next_refresh:
                next_refresh = now + _REFRESH_INTERVAL_SECONDS
                _refresh_overlay(hwnd)

            time.sleep(0.005)
    finally:
        with _overlays_lock:
            _overlay_specs.pop(int(hwnd), None)
            _overlay_visible.discard(int(hwnd))
            _refresh_warned.discard(int(hwnd))


def _close_all() -> None:
    with _overlays_lock:
        handles = list(_overlay_specs)
        _overlay_specs.clear()
        _overlay_visible.clear()

    for hwnd in handles:
        if _user32.IsWindow(hwnd):
            _user32.PostMessageW(hwnd, _WM_CLOSE, 0, 0)


atexit.register(_close_all)


class OverlayMixin(ScriptSupport):
    """屏幕遮罩相关方法。"""

    def show_blur_mask(
        self,
        region: Region,
        *,
        radius: float = 20,
        duration: float = 0,
        mode: MaskMode = "window",
        window: WindowInfo | int | None = None,
    ) -> None:
        """显示一层类似 CSS blur 的实时模糊遮罩。

        遮罩是置顶且鼠标穿透的窗口，不会阻挡鼠标操作。

        Args:
            x: 遮罩横坐标比例（0~1）；窗口模式下相对目标窗口客户区，屏幕模式下相对整个屏幕。
            y: 遮罩纵坐标比例（0~1）；窗口模式下相对目标窗口客户区，屏幕模式下相对整个屏幕。
            width: 遮罩宽度比例（0~1）。
            height: 遮罩高度比例（0~1）。
            mode: `"window"` 用 WGC 截取目标窗口内容，目标窗口失焦后自动隐藏；
                `"screen"` 使用系统背景模糊覆盖屏幕区域。
            window: 窗口模式下的目标窗口，不传时用脚本的默认窗口；屏幕模式忽略。
            radius: 窗口模式下高斯模糊半径（像素），对应 CSS `blur()`；屏幕模式使用系统模糊，半径固定。
            duration: 显示时长（秒）；0 表示一直显示，需要调用 `hide_blur_mask()` 或停止任务才会关闭。
        """
        if mode not in ("window", "screen"):
            raise ValueError(f"未知的遮罩模式：{mode}")

        handle: int | None = self._target(window) if mode == "window" else None

        if mode not in ("window", "screen"):
            raise ValueError(f"未知的遮罩模式：{mode}")
        if mode == "window" and handle is None:
            raise ValueError("窗口遮罩需要指定目标窗口")

        _validate_region(region)
        if not np.isfinite(radius) or radius < 0:
            raise ValueError(f"模糊半径必须是非负数：{radius}")
        if not np.isfinite(duration) or duration < 0:
            raise ValueError(f"显示时长必须是非负数：{duration}")

        ready = threading.Event()
        errors: list[Exception] = []

        thread = threading.Thread(
            target=_run_overlay,
            args=(mode, handle, region, radius, duration, ready, errors),
            name="autotask-blur-mask",
            daemon=False,
        )
        thread.start()

        if not ready.wait(timeout=5):
            raise RuntimeError("创建模糊遮罩超时")

        if errors:
            raise RuntimeError(str(errors[0])) from errors[0]

    def hide_blur_mask(self) -> None:
        """关闭当前脚本显示的所有模糊遮罩。"""
        _close_all()
