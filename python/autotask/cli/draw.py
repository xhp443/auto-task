"""供测试绘制页调用的识别与屏幕绘制命令。

由 Tauri 以 `python -m autotask.cli.draw --mode <onnx|template|text|color> [--pattern 正则] [--color r,g,b] [--threshold 阈值] [--target 句柄] -- <路径...>` 调用，
持续截取画面，并在置顶透明窗口上绘制识别结果：ONNX 检测框、模板匹配框、OCR 匹配框或颜色区域框。
"""

import argparse
import ctypes
import sys
import time
from collections.abc import Callable
from ctypes import wintypes
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from ..mixins.capture.base import capture_frame
from ..utils.detect import (
    Match,
    detect_color,
    detect_onnx,
    detect_templates,
    load_onnx,
    load_templates,
    load_text_matcher,
)

_WS_POPUP = 0x80000000
_WS_EX_LAYERED = 0x00080000
_WS_EX_TRANSPARENT = 0x00000020
_WS_EX_TOPMOST = 0x00000008
_WS_EX_TOOLWINDOW = 0x00000080
_WS_EX_NOACTIVATE = 0x08000000
_SW_HIDE = 0
_SW_SHOWNOACTIVATE = 4
_WM_DESTROY = 0x0002
_WM_NCHITTEST = 0x0084
_WM_ERASEBKGND = 0x0014
_HTTRANSPARENT = -1
_ULW_ALPHA = 0x00000002
_AC_SRC_OVER = 0x00
_AC_SRC_ALPHA = 0x01
_DIB_RGB_COLORS = 0
_BI_RGB = 0
_PM_REMOVE = 0x0001
_WM_QUIT = 0x0012
_ERROR_CLASS_ALREADY_EXISTS = 1410
_CLASS_NAME = "AutoTaskDrawOverlay"
_SRCCOPY = 0x00CC0020
_SM_XVIRTUALSCREEN = 76
_SM_YVIRTUALSCREEN = 77
_SM_CXVIRTUALSCREEN = 78
_SM_CYVIRTUALSCREEN = 79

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
_user32.DefWindowProcW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
_user32.DefWindowProcW.restype = wintypes.LPARAM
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
_user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
_user32.ShowWindow.restype = wintypes.BOOL
_user32.GetDC.argtypes = [wintypes.HWND]
_user32.GetDC.restype = wintypes.HDC
_user32.ReleaseDC.argtypes = [wintypes.HWND, wintypes.HDC]
_user32.ReleaseDC.restype = ctypes.c_int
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
_user32.PostQuitMessage.argtypes = [ctypes.c_int]
_user32.PostQuitMessage.restype = None
_user32.GetSystemMetrics.argtypes = [ctypes.c_int]
_user32.GetSystemMetrics.restype = ctypes.c_int
_user32.IsWindow.argtypes = [wintypes.HWND]
_user32.IsWindow.restype = wintypes.BOOL

_dwmapi = ctypes.WinDLL("dwmapi")
_dwmapi.DwmFlush.argtypes = []
_dwmapi.DwmFlush.restype = ctypes.c_long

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
_gdi32.BitBlt.argtypes = [
    wintypes.HDC,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    wintypes.HDC,
    ctypes.c_int,
    ctypes.c_int,
    wintypes.DWORD,
]
_gdi32.BitBlt.restype = wintypes.BOOL


def _window_proc(hwnd: int, message: int, wparam: int, lparam: int) -> int:
    if message == _WM_NCHITTEST:
        return _HTTRANSPARENT
    if message == _WM_ERASEBKGND:
        return 1
    if message == _WM_DESTROY:
        _user32.PostQuitMessage(0)
        return 0
    return _user32.DefWindowProcW(hwnd, message, wparam, lparam)


_window_proc_ref = _WNDPROC(_window_proc)
_class_registered = False


def _register_class() -> None:
    global _class_registered
    if _class_registered:
        return

    instance = _kernel32.GetModuleHandleW(None)
    window_class = _WNDCLASSEXW()
    window_class.cbSize = ctypes.sizeof(_WNDCLASSEXW)
    window_class.lpfnWndProc = _window_proc_ref
    window_class.hInstance = instance
    window_class.lpszClassName = _CLASS_NAME

    if not _user32.RegisterClassExW(ctypes.byref(window_class)):
        error = ctypes.get_last_error()
        if error != _ERROR_CLASS_ALREADY_EXISTS:
            raise RuntimeError(f"无法注册绘制窗口：{error}")

    _class_registered = True


def _update_layered_window(hwnd: int, x: int, y: int, width: int, height: int, pixels: bytes) -> None:
    memory_dc = _gdi32.CreateCompatibleDC(None)
    if not memory_dc:
        raise RuntimeError("无法创建绘制内存 DC")

    info = _BITMAPINFO()
    info.bmiHeader.biSize = ctypes.sizeof(_BITMAPINFOHEADER)
    info.bmiHeader.biWidth = width
    info.bmiHeader.biHeight = -height
    info.bmiHeader.biPlanes = 1
    info.bmiHeader.biBitCount = 32
    info.bmiHeader.biCompression = _BI_RGB

    bits = ctypes.c_void_p()
    bitmap = _gdi32.CreateDIBSection(memory_dc, ctypes.byref(info), _DIB_RGB_COLORS, ctypes.byref(bits), None, 0)
    address = bits.value
    if not bitmap or not address:
        _gdi32.DeleteDC(memory_dc)
        raise RuntimeError("无法创建绘制位图")

    previous = _gdi32.SelectObject(memory_dc, bitmap)
    pixels_buffer = (ctypes.c_char * len(pixels)).from_buffer_copy(pixels)
    ctypes.memmove(address, pixels_buffer, len(pixels))

    screen_dc = _user32.GetDC(None)
    try:
        if not screen_dc:
            raise RuntimeError("无法获取屏幕 DC")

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
            raise RuntimeError("无法显示绘制窗口")
    finally:
        if screen_dc:
            _user32.ReleaseDC(None, screen_dc)
        _gdi32.SelectObject(memory_dc, previous)
        _gdi32.DeleteObject(bitmap)
        _gdi32.DeleteDC(memory_dc)


def _render_boxes(width: int, height: int, matches: list[Match]) -> bytes:
    canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    font = _label_font()

    for item in matches:
        x1 = max(0, min(width - 1, round(item.x1)))
        y1 = max(0, min(height - 1, round(item.y1)))
        x2 = max(0, min(width - 1, round(item.x2)))
        y2 = max(0, min(height - 1, round(item.y2)))

        draw.rectangle((x1, y1, x2, y2), outline=item.color, width=2)

        if not item.label:
            continue

        left, top, right, bottom = draw.textbbox((0, 0), item.label, font=font)
        text_width = right - left
        text_height = bottom - top
        label_y = y1 - text_height - 6 if y1 - text_height - 6 >= 0 else min(height - 1, y1 + 2)
        label_box = (
            x1,
            max(0, label_y),
            min(width - 1, x1 + text_width + 6),
            min(height - 1, label_y + text_height + 4),
        )

        draw.rectangle(label_box, fill=(0, 0, 0, 210))
        draw.text((x1 + 3, label_box[1] + 2), item.label, font=font, fill=(255, 255, 255, 255))

    rgba = np.asarray(canvas, dtype=np.uint8)
    bgra = np.ascontiguousarray(rgba[..., [2, 1, 0, 3]])

    return bgra.tobytes()


_font_cache: ImageFont.FreeTypeFont | ImageFont.ImageFont | None = None


def _label_font() -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    global _font_cache

    if _font_cache is not None:
        return _font_cache

    for candidate in (
        "C:/Windows/Fonts/msyh.ttc",
        "C:/Windows/Fonts/msyhbd.ttc",
        "C:/Windows/Fonts/simhei.ttf",
        "C:/Windows/Fonts/segoeui.ttf",
    ):
        if Path(candidate).is_file():
            try:
                _font_cache = ImageFont.truetype(candidate, 14)
                return _font_cache
            except OSError:
                continue

    _font_cache = ImageFont.load_default()

    return _font_cache


def _capture_screen_bgr() -> tuple[np.ndarray, tuple[int, int]]:
    left = _user32.GetSystemMetrics(_SM_XVIRTUALSCREEN)
    top = _user32.GetSystemMetrics(_SM_YVIRTUALSCREEN)
    width = _user32.GetSystemMetrics(_SM_CXVIRTUALSCREEN)
    height = _user32.GetSystemMetrics(_SM_CYVIRTUALSCREEN)

    if width <= 0 or height <= 0:
        raise RuntimeError("无法获取屏幕尺寸")

    screen_dc = _user32.GetDC(None)
    if not screen_dc:
        raise RuntimeError("无法获取屏幕 DC")

    memory_dc = _gdi32.CreateCompatibleDC(screen_dc)
    if not memory_dc:
        _user32.ReleaseDC(None, screen_dc)
        raise RuntimeError("无法创建截屏内存 DC")

    info = _BITMAPINFO()
    info.bmiHeader.biSize = ctypes.sizeof(_BITMAPINFOHEADER)
    info.bmiHeader.biWidth = width
    info.bmiHeader.biHeight = -height
    info.bmiHeader.biPlanes = 1
    info.bmiHeader.biBitCount = 32
    info.bmiHeader.biCompression = _BI_RGB

    bits = ctypes.c_void_p()
    bitmap = _gdi32.CreateDIBSection(memory_dc, ctypes.byref(info), _DIB_RGB_COLORS, ctypes.byref(bits), None, 0)
    address = bits.value
    if not bitmap or not address:
        _gdi32.DeleteDC(memory_dc)
        _user32.ReleaseDC(None, screen_dc)
        raise RuntimeError("无法创建截屏位图")

    previous = _gdi32.SelectObject(memory_dc, bitmap)
    try:
        # 不带 CAPTUREBLT，分层窗口（包括绘制遮罩自己）不会进入截屏
        if not _gdi32.BitBlt(memory_dc, 0, 0, width, height, screen_dc, left, top, _SRCCOPY):
            raise RuntimeError("无法截取屏幕")

        raw = ctypes.string_at(address, width * height * 4)
    finally:
        _gdi32.SelectObject(memory_dc, previous)
        _gdi32.DeleteObject(bitmap)
        _gdi32.DeleteDC(memory_dc)
        _user32.ReleaseDC(None, screen_dc)

    bgra = np.frombuffer(raw, dtype=np.uint8).reshape((height, width, 4))
    return np.ascontiguousarray(bgra[:, :, :3]), (left, top)


def _capture_bgr(target: int | None, hide_hwnd: int | None = None) -> tuple[np.ndarray, tuple[int, int]]:
    """抓取待识别画面；指定窗口时用 WGC 只抓该窗口客户区，不会把绘制遮罩抓进去。"""
    if target is not None:
        frame = capture_frame(target, method="wgc")
        return cv2.cvtColor(frame.image, cv2.COLOR_RGB2BGR), frame.origin

    if hide_hwnd is not None and _user32.IsWindow(hide_hwnd):
        _user32.ShowWindow(hide_hwnd, _SW_HIDE)
        _dwmapi.DwmFlush()

        try:
            return _capture_screen_bgr()
        finally:
            _user32.ShowWindow(hide_hwnd, _SW_SHOWNOACTIVATE)
            _dwmapi.DwmFlush()

    return _capture_screen_bgr()


def _create_overlay_window(origin: tuple[int, int], width: int, height: int) -> int:
    _register_class()
    instance = _kernel32.GetModuleHandleW(None)
    hwnd = _user32.CreateWindowExW(
        _WS_EX_LAYERED | _WS_EX_TRANSPARENT | _WS_EX_TOPMOST | _WS_EX_TOOLWINDOW | _WS_EX_NOACTIVATE,
        _CLASS_NAME,
        "AutoTaskDrawOverlay",
        _WS_POPUP,
        origin[0],
        origin[1],
        width,
        height,
        None,
        None,
        instance,
        None,
    )

    if not hwnd:
        raise RuntimeError("无法创建绘制窗口")

    return int(hwnd)


def _pump_messages() -> bool:
    message = wintypes.MSG()

    while _user32.PeekMessageW(ctypes.byref(message), None, 0, 0, _PM_REMOVE):
        if message.message == _WM_QUIT:
            return False
        _user32.TranslateMessage(ctypes.byref(message))
        _user32.DispatchMessageW(ctypes.byref(message))

    return True


def _parse_color(value: str) -> tuple[int, int, int]:
    parts = [part.strip() for part in value.split(",")]

    if len(parts) != 3 or any(not part.isdigit() for part in parts):
        raise ValueError(f"颜色格式不正确：{value}")

    red, green, blue = (int(part) for part in parts)

    if any(channel > 255 for channel in (red, green, blue)):
        raise ValueError(f"颜色通道必须在 0~255 之间：{value}")

    return red, green, blue


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="autotask.cli.draw")
    parser.add_argument("--mode", choices=("onnx", "template", "text", "color"), required=True)
    parser.add_argument("--pattern")
    parser.add_argument("--color")
    parser.add_argument("--threshold", type=float, default=1.0)
    parser.add_argument("--target", type=int, default=None)
    parser.add_argument("paths", nargs="*")
    args = parser.parse_args(sys.argv[1:] if argv is None else argv)

    try:
        detector: Callable[[np.ndarray], list[Match]]

        match args.mode:
            case "onnx":
                if not args.paths:
                    raise ValueError("没有选择 ONNX 模型文件")

                model = load_onnx(args.paths[0])
                detector = lambda screen: detect_onnx(model, screen)
            case "template":
                if not args.paths:
                    raise ValueError("没有选择模板图片")

                templates = load_templates(args.paths)
                detector = lambda screen: detect_templates(screen, templates)
            case "text":
                if not args.pattern:
                    raise ValueError("匹配文字不能为空")

                detector = load_text_matcher(args.pattern)
            case "color":
                if not args.color:
                    raise ValueError("没有选择颜色")

                if not 0 <= args.threshold <= 1:
                    raise ValueError(f"颜色阈值必须在 0~1 之间：{args.threshold}")

                color = _parse_color(args.color)
                threshold = args.threshold
                detector = lambda screen: detect_color(screen, color, threshold=threshold)

        screen, origin = _capture_bgr(args.target)
        height, width = screen.shape[:2]
        hwnd = _create_overlay_window(origin, width, height)
        shown = False
        last_count: int | None = None
        last_screen = screen
        last_origin = origin
        last_error: str | None = None

        while _pump_messages():
            try:
                screen, origin = _capture_bgr(args.target, hwnd)
            except Exception as error:  # noqa: BLE001 - 窗口最小化等瞬时错误保留上一帧
                message = str(error)

                if message != last_error:
                    print(f"[warn] 截图失败，保留上一帧：{message}", file=sys.stderr, flush=True)
                    last_error = message

                screen, origin = last_screen, last_origin
            else:
                last_screen, last_origin = screen, origin
                last_error = None

            height, width = screen.shape[:2]
            matches = detector(screen)

            if len(matches) != last_count:
                print(f"[draw] 绘制 {len(matches)} 个匹配项", flush=True)
                last_count = len(matches)

            pixels = _render_boxes(width, height, matches)
            _update_layered_window(hwnd, origin[0], origin[1], width, height, pixels)

            if not shown:
                _user32.ShowWindow(hwnd, _SW_SHOWNOACTIVATE)
                shown = True

            time.sleep(0.2)
    except KeyboardInterrupt:
        return 130
    except Exception as error:  # noqa: BLE001 - 错误原文交给前端日志
        print(f"[draw] {error}", file=sys.stderr, flush=True)
        return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
