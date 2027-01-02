"""Windows Graphics Capture 截图（直接调 WinRT，按窗口句柄或显示器捕获）。

HDR 显示器上用 FP16 帧池抓原生的 scRGB 画面，再按显示器的 SDR 白电平转成 8 位 sRGB；
SDR 显示器用 8 位 BGRA 帧池，画面由系统直接给出。
"""

from __future__ import annotations

import ctypes
import time
from collections.abc import Callable
from ctypes import POINTER, Structure, byref, c_bool, c_int, c_uint, c_void_p
from dataclasses import dataclass

import numpy as np
import win32api
import win32con
import win32gui

from ...utils.window import client_rect, frame_bounds
from . import _com, _d3d, _hdr

# 一帧最多等这么久；窗口没在渲染或已经最小化时一直等不到
_TIMEOUT = 1.0
# 已经有画面时最多再等这么久：新画面还在路上就等到了，没有就是画面没变、复用上一帧
_SETTLE = 0.05
# 帧池里放几帧，文档要求至少 2；攒满以后没人取，系统会把新画面丢掉
_BUFFERS = 2
# 轮询取帧的间隔
_POLL = 0.002

# RO_INIT_MULTITHREADED：WinRT 要求线程先初始化成多线程套间
_RO_INIT_MULTITHREADED = 1

_CLASS_CAPTURE_ITEM = "Windows.Graphics.Capture.GraphicsCaptureItem"
_CLASS_FRAME_POOL = "Windows.Graphics.Capture.Direct3D11CaptureFramePool"

_IID_CAPTURE_ITEM = _com.guid("79c3f95b-31f7-4ec2-a464-632ef5d30760")
_IID_CAPTURE_ITEM_INTEROP = _com.guid("3628e81b-3cac-4c60-b7f4-23ce0e0c3356")
_IID_SESSION2 = _com.guid("2c39ae40-7d2e-5044-804e-8b6799d4cf9e")
_IID_SESSION3 = _com.guid("f2cdd966-22ae-5ea1-9596-3a289344c3be")
_IID_FRAME_POOL_STATICS2 = _com.guid("589b103f-6bbc-5df5-a991-02e28b3b66d5")
_IID_DXGI_INTERFACE_ACCESS = _com.guid("a9b3d012-3df2-4ee3-b8d1-8695f457d3c1")

# vtable 下标；WinRT 接口都以 IInspectable 开头，前六个方法占 0~5
_INTEROP_CREATE_FOR_WINDOW = 3
_INTEROP_CREATE_FOR_MONITOR = 4
_DXGI_INTERFACE_ACCESS_GET_INTERFACE = 3
_ITEM_SIZE = 7
_POOL_CREATE_FREE_THREADED = 6
_POOL_RECREATE = 6
_POOL_TRY_GET_NEXT_FRAME = 7
_POOL_CREATE_SESSION = 10
_FRAME_SURFACE = 6
_SESSION_START = 6
_SESSION_SET_CURSOR = 7
_SESSION_SET_BORDER = 7

_combase = ctypes.WinDLL("combase", use_last_error=True)
_combase.RoInitialize.argtypes = [c_int]
_combase.RoInitialize.restype = _com.HRESULT
_combase.RoGetActivationFactory.argtypes = [c_void_p, c_void_p, POINTER(c_void_p)]
_combase.RoGetActivationFactory.restype = _com.HRESULT
_combase.WindowsCreateString.argtypes = [ctypes.c_wchar_p, c_uint, POINTER(c_void_p)]
_combase.WindowsCreateString.restype = _com.HRESULT
_combase.WindowsDeleteString.argtypes = [c_void_p]
_combase.WindowsDeleteString.restype = _com.HRESULT

_d3d11 = ctypes.WinDLL("d3d11", use_last_error=True)
_d3d11.CreateDirect3D11DeviceFromDXGIDevice.argtypes = [c_void_p, POINTER(c_void_p)]
_d3d11.CreateDirect3D11DeviceFromDXGIDevice.restype = _com.HRESULT


class _SizeInt32(Structure):
    _fields_ = [("width", c_int), ("height", c_int)]


@dataclass(slots=True)
class _Screen:
    """主显示器的整屏捕获会话。

    Attributes:
        capture: 捕获会话。
        origin: 显示器左上角的屏幕坐标。
    """

    capture: _Capture
    origin: tuple[int, int]


class _Capture:
    """一次 WGC 捕获会话：捕获目标、帧池和读取纹理都建好，可以反复取帧。

    构造时接管 `item` 的所有权，构造失败也会把它释放掉。
    """

    def __init__(self, item: int, device: str, *, cursor: bool = False) -> None:
        self._item = item
        self._display = device
        color = _hdr.display_color(device)
        self.size = _item_size(item)
        self.hdr = False
        self.cursor = cursor
        self._format = _d3d.FORMAT_B8G8R8A8_UNORM
        self._last: np.ndarray | None = None
        self._device = 0
        self._context = 0
        self._winrt_device = 0
        self._pool = 0
        self._session = 0
        self._reader: _d3d.TextureReader | None = None

        try:
            self._device, self._context = _d3d.create_device()
            self._reader = _d3d.TextureReader(self._device, self._context)
            self._winrt_device = _winrt_device(self._device)
            self._pool = self._new_pool(color.hdr)
            self._session = self._new_session(cursor)
            _com.check(_com.call(self._session, _SESSION_START, ()), "窗口捕获失败：StartCapture")
        except Exception:
            self.close()
            raise

    @property
    def closed(self) -> bool:
        """捕获已经关闭，不能再取帧。"""
        return self._item == 0

    def take(self, timeout: float) -> np.ndarray | None:
        """连续取帧用（录屏）：取帧池里最新的一帧画面，返回 H×W×3 的 8 位 RGB；还没有画面时返回 None。

        `timeout` 是等新画面的最长时间；已经有画面时最多再等 `_SETTLE` 秒，等不到就当画面没变化，复用上一帧。
        """
        deadline = time.perf_counter() + (timeout if self._last is None else min(timeout, _SETTLE))

        while True:
            frame, _ = _latest_frame(self._pool)

            if frame:
                image = self._read_frame(frame)

                if image is not None:
                    self._last = image
                    return image

            if time.perf_counter() >= deadline:
                return self._last

            time.sleep(_POLL)

    def snapshot(self, timeout: float) -> np.ndarray | None:
        """一次性截图用：抓一张当前画面，返回 H×W×3 的 8 位 RGB；等不到画面时返回 None。

        和 `self.take` 不同，这里返回的必须是调用之后的画面：帧池里之前攒下的不算数，帧池攒满以后系统会把新画面丢掉，攒下的帧可能早就不是当前画面了。
        """
        deadline = time.perf_counter() + timeout

        latest, count = _latest_frame(self._pool)

        if count >= _BUFFERS:
            # 帧池满过，中间有画面被系统丢掉了，攒下的帧已经不可信：丢掉它们等系统再送一帧；
            # 画面不动了就不会再有新帧，等不到就重建会话重新抓
            _com.release(latest)
            image = self._wait_new_frame(time.perf_counter() + _SETTLE)

            if image is not None:
                self._last = image
                return image

            self._last = None
            self._restart()
        elif latest:
            # 帧池没满，攒下的最后一帧就是画面最新的状态
            image = self._read_frame(latest)

            if image is not None:
                self._last = image
                return image

        # 画面没变化时不会有新帧：有上一帧可退回就只等一小会儿，没有时等到 timeout
        if self._last is not None:
            image = self._wait_new_frame(min(time.perf_counter() + _SETTLE, deadline))
        else:
            image = self._wait_new_frame(deadline)

        if image is not None:
            self._last = image
            return image

        return self._last

    def _wait_new_frame(self, until: float) -> np.ndarray | None:
        """等系统送来一帧新画面，最多等到 `until`；等到了返回画面，等不到返回 None。"""
        while True:
            frame = _next_frame(self._pool)

            if frame:
                image = self._read_frame(frame)

                if image is not None:
                    return image

            if time.perf_counter() >= until:
                return None

            time.sleep(_POLL)

    def _read_frame(self, frame: int) -> np.ndarray | None:
        """把一帧读成 RGB 并释放帧，窗口正在改尺寸时重建帧池并返回 None。"""
        try:
            return self._image(frame)
        finally:
            _com.release(frame)

    def _restart(self) -> None:
        """重建帧池与捕获会话：丢掉攒下的画面，按最新尺寸重新开始捕获。"""
        _com.release(self._session)
        _com.release(self._pool)
        self._session = 0
        self._pool = 0
        self._last = None

        try:
            self.size = _item_size(self._item)
            self.hdr = False
            self._pool = self._new_pool(_hdr.display_color(self._display).hdr)
            self._session = self._new_session(self.cursor)
            _com.check(_com.call(self._session, _SESSION_START, ()), "窗口捕获失败：StartCapture")
        except Exception:
            self.close()
            raise

    def close(self) -> None:
        """结束捕获，释放帧池与 D3D 设备。"""
        _com.release(self._session)
        _com.release(self._pool)
        _com.release(self._winrt_device)

        if self._reader is not None:
            self._reader.close()
            self._reader = None

        _com.release(self._context)
        _com.release(self._device)
        _com.release(self._item)

        self._session = 0
        self._pool = 0
        self._winrt_device = 0
        self._context = 0
        self._device = 0
        self._item = 0

    def _new_pool(self, hdr: bool) -> int:
        """HDR 显示器用 FP16 帧池抓原始画面，否则用 8 位 BGRA 帧池。"""
        if hdr:
            try:
                pool = _create_pool(self._winrt_device, _d3d.FORMAT_R16G16B16A16_FLOAT, self.size)
            except RuntimeError:
                # 驱动不支持 FP16 帧池时退回 8 位画面，由系统转成 SDR
                pass
            else:
                self.hdr = True
                self._format = _d3d.FORMAT_R16G16B16A16_FLOAT

                return pool

        self._format = _d3d.FORMAT_B8G8R8A8_UNORM

        return _create_pool(self._winrt_device, _d3d.FORMAT_B8G8R8A8_UNORM, self.size)

    def _new_session(self, cursor: bool) -> int:
        session = c_void_p()
        _com.check(
            _com.call(
                self._pool,
                _POOL_CREATE_SESSION,
                (c_void_p, POINTER(c_void_p)),
                c_void_p(self._item),
                byref(session),
            ),
            "窗口捕获失败：CreateCaptureSession",
        )
        started = _com.require(session.value, "窗口捕获失败：CreateCaptureSession")
        _set_session_options(started, cursor)

        return started

    def _image(self, frame: int) -> np.ndarray | None:
        """把一帧读成 RGB；窗口正在改尺寸时先重建帧池，这一帧就不要了。"""
        surface = c_void_p()
        _com.check(
            _com.call(frame, _FRAME_SURFACE, (POINTER(c_void_p),), byref(surface)),
            "窗口捕获失败：Direct3D11CaptureFrame::Surface",
        )

        try:
            texture = _texture_of(_com.require(surface.value, "窗口捕获失败：Direct3D11CaptureFrame::Surface"))
        finally:
            _com.release(surface.value)

        reader = self._reader

        if reader is None:
            raise RuntimeError("窗口捕获已经关闭")

        try:
            with reader.read(texture) as (pixels, row_pitch, width, height, fmt):
                if (width, height) != self.size:
                    self._resize()

                    return None

                white_level = _hdr.display_color(self._display).white_level
                image, _hdr_frame = _d3d.to_rgb(pixels, row_pitch, width, height, fmt, white_level)
        finally:
            _com.release(texture)

        return image

    def _resize(self) -> None:
        """窗口或显示器改了尺寸，按新尺寸重建帧池。"""
        size = _item_size(self._item)

        if size == self.size:
            # 帧池里的新画面还没到，下一轮循环再看
            return

        _com.check(
            _com.call(
                self._pool,
                _POOL_RECREATE,
                (c_void_p, c_int, c_int, _SizeInt32),
                c_void_p(self._winrt_device),
                self._format,
                _BUFFERS,
                _SizeInt32(*size),
            ),
            "窗口捕获失败：Recreate",
        )
        self.size = size
        # 尺寸变了，上一帧不能再用
        self._last = None


def grab_screen(cursor: bool = False) -> tuple[np.ndarray, tuple[int, int], bool]:
    """抓主显示器的整屏画面，返回 RGB 画面、画面左上角的屏幕坐标与是否来自 HDR。

    `cursor` 为 True 时把鼠标指针一起截进去，默认不截。
    """
    last_error = "没有取到画面"

    for _ in range(2):
        session = _screen_session(cursor)
        capture = session.capture
        image = capture.snapshot(_TIMEOUT)

        if image is None:
            last_error = "没有取到画面（显示器可能锁屏或正在切换分辨率）"
        elif (image.shape[1], image.shape[0]) == capture.size:
            return image, session.origin, capture.hdr
        else:
            width, height = capture.size
            last_error = f"画面尺寸 {image.shape[1]}×{image.shape[0]} 与显示器 {width}×{height} 不一致"

        _drop_screen()

    raise RuntimeError(f"WGC 整屏截图失败：{last_error}")


def grab(hwnd: int, cursor: bool = False) -> tuple[np.ndarray, tuple[int, int], bool]:
    """抓指定窗口句柄的客户区，返回 RGB 画面、画面左上角的屏幕坐标与是否来自 HDR。

    `cursor` 为 True 时把鼠标指针一起截进去，默认不截。
    """
    if win32gui.IsIconic(hwnd):
        raise RuntimeError(f"窗口 {hwnd} 已最小化，WGC 无法截图")

    # 窗口刚改过尺寸时帧池里的画面还是旧尺寸，重建一次再试
    last_error = "未知错误"

    for _ in range(2):
        capture = _session(hwnd, cursor)
        image = capture.snapshot(_TIMEOUT)

        if image is None:
            last_error = "没有取到画面（窗口可能已最小化或被销毁）"
            _drop(hwnd)

            continue

        bounds = frame_bounds(hwnd)
        bounds_width = bounds[2] - bounds[0]
        bounds_height = bounds[3] - bounds[1]

        if image.shape[1] == bounds_width and image.shape[0] == bounds_height:
            rgb, origin = _cut_client(image, hwnd, bounds)

            return rgb, origin, capture.hdr

        last_error = f"画面尺寸 {image.shape[1]}×{image.shape[0]} 与窗口 {bounds_width}×{bounds_height} 不一致"
        _drop(hwnd)

    raise RuntimeError(f"WGC 截图失败：{last_error}")


def close() -> None:
    """释放全部捕获会话。"""
    for hwnd in list(_sessions):
        _drop(hwnd)

    _drop_screen()


class WindowStream:
    """录制视频用的持续窗口捕获：一次创建反复取帧，不会因为窗口没刷新而卡住等待。"""

    def __init__(self, hwnd: int, cursor: bool = False) -> None:
        if win32gui.IsIconic(hwnd):
            raise RuntimeError(f"窗口 {hwnd} 已最小化，WGC 无法截图")

        self.hwnd = hwnd

        try:
            self._capture = _Capture(_window_item(hwnd), _window_device(hwnd), cursor=cursor)
        except RuntimeError as error:
            raise RuntimeError(f"无法捕获窗口 {hwnd}：{error}") from error

        self.hdr = self._capture.hdr

    def take[T](self, process: Callable[[np.ndarray], T], timeout: float) -> T | None:
        """把一帧 RGB 画面交给 `process` 处理；`process` 返回什么就返回什么，超时返回 None。"""
        image = self._capture.take(timeout)

        if image is None:
            return None

        return process(image)

    def close(self) -> None:
        self._capture.close()


class ScreenStream:
    """录制视频用的持续整屏捕获：复用主显示器的会话，连续取帧不用每次重建。"""

    def __init__(self, cursor: bool = False) -> None:
        session = _screen_session(cursor)
        self.origin = session.origin
        self.size = session.capture.size
        self.hdr = session.capture.hdr
        self._session = session

    def take[T](self, process: Callable[[np.ndarray], T], timeout: float) -> T | None:
        image = self._session.capture.take(timeout)

        if image is None:
            return None

        return process(image)

    def close(self) -> None:
        _drop_screen()


_sessions: dict[int, _Capture] = {}
# 整屏捕获会话，复用同一个才能连续快速取帧
_screen: _Screen | None = None


def _session(hwnd: int, cursor: bool = False) -> _Capture:
    capture = _sessions.get(hwnd)

    # 是否截指针是建会话时定下的，换了设置就重建一个，运行中切换系统不一定马上出新画面
    if capture is not None and capture.cursor == cursor and not capture.closed:
        return capture

    _drop(hwnd)
    capture = _Capture(_window_item(hwnd), _window_device(hwnd), cursor=cursor)
    _sessions[hwnd] = capture

    return capture


def _drop(hwnd: int) -> None:
    capture = _sessions.pop(hwnd, None)

    if capture is not None:
        capture.close()


def _screen_session(cursor: bool = False) -> _Screen:
    global _screen

    if _screen is not None and _screen.capture.cursor == cursor and not _screen.capture.closed:
        return _screen

    _drop_screen()
    monitor = _primary_monitor()
    origin, _size, name = _monitor_bounds(monitor)
    _screen = _Screen(capture=_Capture(_monitor_item(monitor), name, cursor=cursor), origin=origin)

    return _screen


def _drop_screen() -> None:
    global _screen

    if _screen is not None:
        _screen.capture.close()
        _screen = None


def _primary_monitor() -> int:
    """主显示器的句柄：整屏截图与主显示器坐标都按它来。"""
    monitor = win32api.MonitorFromPoint((0, 0), win32con.MONITOR_DEFAULTTOPRIMARY)

    return int(monitor)


def _monitor_bounds(monitor: int) -> tuple[tuple[int, int], tuple[int, int], str]:
    """返回显示器的（左上角坐标, 尺寸, GDI 设备名），坐标与尺寸都是物理像素。"""
    info = win32api.GetMonitorInfo(monitor)
    left, top, right, bottom = info["Monitor"]

    return (left, top), (right - left, bottom - top), str(info.get("Device", ""))


def _window_device(hwnd: int) -> str:
    """窗口所在显示器的 GDI 设备名，用它查 HDR 状态与 SDR 白电平。"""
    monitor = win32api.MonitorFromWindow(hwnd, win32con.MONITOR_DEFAULTTONEAREST)

    return _monitor_bounds(int(monitor))[2]


def _cut_client(
    image: np.ndarray,
    hwnd: int,
    bounds: tuple[int, int, int, int],
) -> tuple[np.ndarray, tuple[int, int]]:
    """按客户区裁掉标题栏与边框。"""
    left, top, right, bottom = client_rect(hwnd)
    width, height = right - left, bottom - top
    offset_x, offset_y = left - bounds[0], top - bounds[1]

    if offset_x < 0 or offset_y < 0:
        raise RuntimeError(f"WGC 的画面不包含窗口 {hwnd} 的客户区（窗口可能刚被移动）")

    client = image[offset_y : offset_y + height, offset_x : offset_x + width]

    if client.shape[0] != height or client.shape[1] != width:
        raise RuntimeError(f"WGC 裁剪客户区越界：窗口 {hwnd} 的客户区 {width}×{height}")

    return np.ascontiguousarray(client), (left, top)


def _window_item(hwnd: int) -> int:
    """按窗口句柄创建捕获目标。"""
    return _capture_item(_INTEROP_CREATE_FOR_WINDOW, c_void_p(hwnd), f"窗口 {hwnd}")


def _monitor_item(monitor: int) -> int:
    """按显示器句柄创建捕获目标。"""
    return _capture_item(_INTEROP_CREATE_FOR_MONITOR, c_void_p(monitor), f"显示器 {monitor}")


def _capture_item(index: int, handle: c_void_p, target: str) -> int:
    """调 GraphicsCaptureItem 的 interop 接口，拿到要捕获的窗口或显示器。"""
    interop = _activation_factory(_CLASS_CAPTURE_ITEM, _IID_CAPTURE_ITEM_INTEROP)
    item = c_void_p()

    try:
        _com.check(
            _com.call(
                interop,
                index,
                (c_void_p, c_void_p, POINTER(c_void_p)),
                handle,
                _com.iid_pointer(_IID_CAPTURE_ITEM),
                byref(item),
            ),
            f"窗口捕获失败：无法捕获{target}",
        )
    finally:
        _com.release(interop)

    return _com.require(item.value, f"窗口捕获失败：无法捕获{target}")


def _activation_factory(class_name: str, iid: _com.GUID) -> int:
    """取 WinRT 类的激活工厂，静态方法与 interop 接口都在它上面。"""
    # WinRT 要求当前线程先初始化成多线套间，已经初始化过的线程重复调用没关系
    _combase.RoInitialize(_RO_INIT_MULTITHREADED)

    name = c_void_p()
    _com.check(
        _combase.WindowsCreateString(class_name, len(class_name), byref(name)),
        f"窗口捕获失败：WindowsCreateString({class_name})",
    )

    try:
        factory = c_void_p()
        _com.check(
            _combase.RoGetActivationFactory(name, _com.iid_pointer(iid), byref(factory)),
            f"窗口捕获失败：RoGetActivationFactory({class_name})",
        )
    finally:
        _combase.WindowsDeleteString(name)

    return _com.require(factory.value, f"窗口捕获失败：RoGetActivationFactory({class_name})")


def _item_size(item: int) -> tuple[int, int]:
    size = _SizeInt32()
    _com.check(
        _com.call(item, _ITEM_SIZE, (POINTER(_SizeInt32),), byref(size)), "窗口捕获失败：IGraphicsCaptureItem::Size"
    )

    return size.width, size.height


def _create_pool(device: int, fmt: int, size: tuple[int, int]) -> int:
    """建一个不吃消息循环的帧池（CreateFreeThreaded），之后轮询取帧就行。"""
    statics = _activation_factory(_CLASS_FRAME_POOL, _IID_FRAME_POOL_STATICS2)
    pool = c_void_p()

    try:
        _com.check(
            _com.call(
                statics,
                _POOL_CREATE_FREE_THREADED,
                (c_void_p, c_int, c_int, _SizeInt32, POINTER(c_void_p)),
                c_void_p(device),
                fmt,
                _BUFFERS,
                _SizeInt32(*size),
                byref(pool),
            ),
            "窗口捕获失败：CreateFreeThreaded",
        )
    finally:
        _com.release(statics)

    return _com.require(pool.value, "窗口捕获失败：CreateFreeThreaded")


def _winrt_device(device: int) -> int:
    """把 D3D11 设备包成 WinRT 的 IDirect3DDevice，帧池要用它。"""
    dxgi = _com.query_interface(device, _d3d.IID_IDXGIDevice, "窗口捕获失败：QueryInterface")
    graphics = c_void_p()

    try:
        _com.check(
            _d3d11.CreateDirect3D11DeviceFromDXGIDevice(c_void_p(dxgi), byref(graphics)),
            "窗口捕获失败：CreateDirect3D11DeviceFromDXGIDevice",
        )
    finally:
        _com.release(dxgi)

    return _com.require(graphics.value, "窗口捕获失败：CreateDirect3D11DeviceFromDXGIDevice")


def _set_session_options(session: int, cursor: bool) -> None:
    """设置是否捕获鼠标指针、是否显示捕获边框；老系统上没有这些接口，失败就算了。"""
    session2 = _com.find_interface(session, _IID_SESSION2)

    if session2:
        try:
            _com.call(session2, _SESSION_SET_CURSOR, (c_bool,), cursor)
        finally:
            _com.release(session2)

    session3 = _com.find_interface(session, _IID_SESSION3)

    if session3:
        try:
            # 黄色捕获边框是 Win11 的提示，能关就关
            _com.call(session3, _SESSION_SET_BORDER, (c_bool,), False)
        finally:
            _com.release(session3)


def _next_frame(pool: int) -> int:
    """取帧池里排在最前面的一帧；没有画面时返回 0。"""
    frame = c_void_p()
    hr = _com.call(pool, _POOL_TRY_GET_NEXT_FRAME, (POINTER(c_void_p),), byref(frame))

    if _com.mask(hr) != 0:
        return 0

    return frame.value or 0


def _latest_frame(pool: int) -> tuple[int, int]:
    """取帧池里最新的一帧，更早的都直接放掉；返回（帧, 攒了几帧）。

    帧池本身是个队列，平时没人取时画面会攒在里面，只拿一帧会拿到很久以前的画面；
    攒满以后系统会把新画面丢掉，所以攒满时要当作画面已经不可信。
    """
    latest = 0
    count = 0

    while True:
        frame = _next_frame(pool)

        if not frame:
            return latest, count

        _com.release(latest)
        latest = frame
        count += 1


def _texture_of(surface: int) -> int:
    """从 WinRT 的画面表面拿出 D3D11 纹理，用完要释放。"""
    access = _com.query_interface(surface, _IID_DXGI_INTERFACE_ACCESS, "窗口捕获失败：QueryInterface")

    try:
        texture = c_void_p()
        _com.check(
            _com.call(
                access,
                _DXGI_INTERFACE_ACCESS_GET_INTERFACE,
                (c_void_p, POINTER(c_void_p)),
                _com.iid_pointer(_d3d.IID_ID3D11Texture2D),
                byref(texture),
            ),
            "窗口捕获失败：IDirect3DDxgiInterfaceAccess::GetInterface",
        )
    finally:
        _com.release(access)

    return _com.require(texture.value, "窗口捕获失败：IDirect3DDxgiInterfaceAccess::GetInterface")
