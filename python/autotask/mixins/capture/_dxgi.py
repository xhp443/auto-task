"""桌面复制（DXGI Desktop Duplication）截图。

限制：抓的是目标窗口所在显示器的整屏画面，被遮挡的窗口也在里面、抓不到窗口自身内容，
不包含鼠标指针，锁屏、UAC 安全桌面与被保护内容会被系统拒绝（`DXGI_ERROR_ACCESS_LOST`）。

HDR 显示器上复制出来的是 scRGB 的 FP16 纹理，这里按显示器的 SDR 白电平转成 8 位 sRGB。
"""

import ctypes
from ctypes import POINTER, Structure, byref, c_int, c_long, c_uint, c_void_p

import numpy as np
import win32api

from . import _com, _d3d, _hdr

_DXGI_ERROR_NOT_FOUND = 0x887A0002
_DXGI_ERROR_ACCESS_LOST = 0x887A0026
_DXGI_ERROR_WAIT_TIMEOUT = 0x887A0027
_DXGI_ERROR_INVALID_CALL = 0x887A0001

# DXGI_MODE_ROTATION
_ROTATION_90 = 2
_ROTATION_180 = 3
_ROTATION_270 = 4

# 一帧最多等这么久；超时说明画面没变化，复用上一帧
_FRAME_TIMEOUT_MS = 200
# 刚开始复制时第一帧经常是空帧，要多等几轮才出真实画面
_FIRST_ATTEMPTS = 10

_dxgi = ctypes.WinDLL("dxgi", use_last_error=True)
_dxgi.CreateDXGIFactory1.argtypes = [c_void_p, POINTER(c_void_p)]
_dxgi.CreateDXGIFactory1.restype = _com.HRESULT


class _RECT(Structure):
    _fields_ = [("left", c_long), ("top", c_long), ("right", c_long), ("bottom", c_long)]


class _OUTPUT_DESC(Structure):
    _fields_ = [
        ("DeviceName", ctypes.c_wchar * 32),
        ("DesktopCoordinates", _RECT),
        ("AttachedToDesktop", c_int),
        ("Rotation", c_int),
        ("Monitor", c_void_p),
    ]


class _FRAME_INFO(Structure):
    """`DXGI_OUTDUPL_FRAME_INFO` 里的时间戳与矩形这里用不到，留成不透明缓冲区。"""

    _fields_ = [("_data", ctypes.c_ubyte * 64)]


_IID_IDXGIOutput1 = _com.guid("00cddea8-939b-4b83-a340-a685226666cc")
_IID_IDXGIOutput5 = _com.guid("80a07424-ab52-42eb-833c-0c42fd282d98")
_IID_IDXGIFactory1 = _com.guid("770aae78-f26f-4dba-a829-253c83d1b387")

# vtable 下标：IUnknown 占 0~2，之后按接口声明顺序排列
_IDXGIFACTORY_ENUM_ADAPTERS1 = 12
_IDXGIADAPTER_ENUM_OUTPUTS = 7
_IDXGIOUTPUT_GET_DESC = 7
_IDXGIOUTPUT1_DUPLICATE_OUTPUT = 22
_IDXGIOUTPUT5_DUPLICATE_OUTPUT1 = 26
_IDXGIOUTPUTDUPLICATION_ACQUIRE_NEXT_FRAME = 8
_IDXGIOUTPUTDUPLICATION_RELEASE_FRAME = 14


def _outputs() -> list[tuple[int, int, _OUTPUT_DESC]]:
    """列出所有接到桌面的输出，元素为（adapter, output, 描述）。"""
    factory = c_void_p()

    _com.check(
        _dxgi.CreateDXGIFactory1(_com.iid_pointer(_IID_IDXGIFactory1), byref(factory)),
        "桌面复制失败：CreateDXGIFactory1",
    )

    found: list[tuple[int, int, _OUTPUT_DESC]] = []
    factory_ptr = _com.require(factory.value, "桌面复制失败：CreateDXGIFactory1")

    try:
        index = 0

        while True:
            adapter = c_void_p()
            hr = _com.call(
                factory_ptr,
                _IDXGIFACTORY_ENUM_ADAPTERS1,
                (c_uint, POINTER(c_void_p)),
                index,
                byref(adapter),
            )

            if _com.mask(hr) == _DXGI_ERROR_NOT_FOUND:
                break

            _com.check(hr, "桌面复制失败：EnumAdapters1")

            adapter_ptr = _com.require(adapter.value, "桌面复制失败：EnumAdapters1")

            try:
                found.extend(_adapter_outputs(adapter_ptr))
            except RuntimeError:
                _com.release(adapter_ptr)
                raise

            index += 1
    finally:
        _com.release(factory_ptr)

    return found


def _adapter_outputs(adapter: int) -> list[tuple[int, int, _OUTPUT_DESC]]:
    outputs: list[tuple[int, int, _OUTPUT_DESC]] = []
    index = 0

    while True:
        output = c_void_p()
        hr = _com.call(adapter, _IDXGIADAPTER_ENUM_OUTPUTS, (c_uint, POINTER(c_void_p)), index, byref(output))

        if _com.mask(hr) == _DXGI_ERROR_NOT_FOUND:
            return outputs

        _com.check(hr, "桌面复制失败：EnumOutputs")

        output_ptr = _com.require(output.value, "桌面复制失败：EnumOutputs")
        desc = _OUTPUT_DESC()
        _com.check(
            _com.call(output_ptr, _IDXGIOUTPUT_GET_DESC, (POINTER(_OUTPUT_DESC),), byref(desc)),
            "桌面复制失败：IDXGIOutput::GetDesc",
        )

        outputs.append((adapter, output_ptr, desc))
        index += 1


def _select(point: tuple[int, int]) -> tuple[int, int, _OUTPUT_DESC]:
    """找出 point 所在的显示器，其余输出全部释放。"""
    outputs = _outputs()
    chosen: int | None = None

    for index, (_adapter, _output, desc) in enumerate(outputs):
        rect = desc.DesktopCoordinates

        if desc.AttachedToDesktop and rect.left <= point[0] < rect.right and rect.top <= point[1] < rect.bottom:
            chosen = index
            break

    if chosen is None:
        for _adapter, output, _desc in outputs:
            _com.release(output)

        raise RuntimeError(f"没有显示器包含坐标 {point}，桌面复制只能抓已接入的显示器")

    for index, (_adapter, output, _desc) in enumerate(outputs):
        if index != chosen:
            _com.release(output)

    return outputs[chosen]


class Duplication:
    """一个显示器的桌面复制会话，可以反复取帧。"""

    def __init__(self, point: tuple[int, int]) -> None:
        self._adapter, self._output, desc = _select(point)
        rect = desc.DesktopCoordinates
        self.origin = (rect.left, rect.top)
        self.bounds = (rect.left, rect.top, rect.right, rect.bottom)
        self._rotation = desc.Rotation
        self._device_name = desc.DeviceName
        self._device, self._context = _d3d.create_device(self._adapter)
        self._dxgi_device = _com.query_interface(self._device, _d3d.IID_IDXGIDevice, "桌面复制失败：QueryInterface")
        self._duplication = self._start()
        self._reader = _d3d.TextureReader(self._device, self._context)
        self._last: np.ndarray | None = None
        self._hdr = False

    def contains(self, point: tuple[int, int]) -> bool:
        return self.bounds[0] <= point[0] < self.bounds[2] and self.bounds[1] <= point[1] < self.bounds[3]

    def grab(self, timeout_ms: int | None = None) -> tuple[np.ndarray, tuple[int, int], bool]:
        """取当前桌面最新的一帧，返回画面、原点与画面是否来自 HDR。

        timeout_ms 为等待新画面的最长时间，不传时用默认值；录视频时传 0 表示不等待，直接复用上一帧。
        """
        wait = _FRAME_TIMEOUT_MS if timeout_ms is None else timeout_ms
        attempts = _FIRST_ATTEMPTS if self._last is None else 1

        for _ in range(attempts):
            if self._acquire(wait):
                break

        if self._last is None:
            raise RuntimeError("桌面复制没有取到画面（锁屏、远程会话或显示驱动不支持时会出现）")

        return self._last, self.origin, self._hdr

    def close(self) -> None:
        self._reader.close()
        _com.release(self._duplication)
        _com.release(self._dxgi_device)
        _com.release(self._context)
        _com.release(self._device)
        _com.release(self._output)
        _com.release(self._adapter)

        self._duplication = 0

    def _start(self) -> int:
        """开始复制桌面，尽量要一张 FP16 画面。

        HDR 显示器上老接口 `DuplicateOutput` 给的还是 8 位画面，而且颜色是偏亮偏灰的；`DuplicateOutput1` 才能要到原始的 FP16 画面，交给自己按 SDR 白电平转换。
        """
        output5 = _com.find_interface(self._output, _IID_IDXGIOutput5)

        if output5:
            try:
                duplication = self._duplicate_output1(output5)
            finally:
                _com.release(output5)

            if duplication:
                return duplication

        return self._duplicate_output()

    def _duplicate_output1(self, output: int) -> int:
        """问系统要 FP16 画面，显示器没开 HDR 时会退而给出 8 位画面。"""
        formats = (c_uint * 2)(_d3d.FORMAT_R16G16B16A16_FLOAT, _d3d.FORMAT_B8G8R8A8_UNORM)
        duplication = c_void_p()
        hr = _com.call(
            output,
            _IDXGIOUTPUT5_DUPLICATE_OUTPUT1,
            (c_void_p, c_uint, c_uint, POINTER(c_uint), POINTER(c_void_p)),
            c_void_p(self._dxgi_device),
            0,
            len(formats),
            formats,
            byref(duplication),
        )

        # 老系统或者远程会话里这个接口用不了，交给 DuplicateOutput 再试一次
        if _com.mask(hr) != 0:
            return 0

        return duplication.value or 0

    def _duplicate_output(self) -> int:
        output1 = _com.query_interface(self._output, _IID_IDXGIOutput1, "桌面复制失败：QueryInterface")
        duplication = c_void_p()

        try:
            _com.check(
                _com.call(
                    output1,
                    _IDXGIOUTPUT1_DUPLICATE_OUTPUT,
                    (c_void_p, POINTER(c_void_p)),
                    c_void_p(self._dxgi_device),
                    byref(duplication),
                ),
                "桌面复制失败：DuplicateOutput",
            )
        finally:
            _com.release(output1)

        return _com.require(duplication.value, "桌面复制失败：DuplicateOutput")

    def _restart(self) -> None:
        """锁屏、切换分辨率之后复制会失效，重新开一次。"""
        _com.release(self._duplication)
        self._duplication = self._start()
        self._last = None

    def _acquire(self, timeout_ms: int = _FRAME_TIMEOUT_MS) -> bool:
        """抓一帧存进 `_last`，画面没变化时返回 False。"""
        info = _FRAME_INFO()
        resource = c_void_p()
        hr = _com.call(
            self._duplication,
            _IDXGIOUTPUTDUPLICATION_ACQUIRE_NEXT_FRAME,
            (c_uint, POINTER(_FRAME_INFO), POINTER(c_void_p)),
            timeout_ms,
            byref(info),
            byref(resource),
        )
        code = _com.mask(hr)

        if code == _DXGI_ERROR_WAIT_TIMEOUT:
            # 画面没变化，上一帧就是当前画面
            return False

        if code == _DXGI_ERROR_ACCESS_LOST:
            self._restart()

            return False

        if code == _DXGI_ERROR_INVALID_CALL:
            # 上一帧没释放成功时复制会卡住，重开一次比一直报错好
            self._restart()

            return False

        _com.check(hr, "桌面复制失败：AcquireNextFrame")

        frames = ctypes.c_uint.from_buffer(info, 16).value

        try:
            texture = _com.query_interface(
                _com.require(resource.value, "桌面复制失败：AcquireNextFrame"),
                _d3d.IID_ID3D11Texture2D,
                "桌面复制失败：QueryInterface",
            )

            try:
                image, hdr = self._read(texture)
            finally:
                _com.release(texture)
        finally:
            _com.release(resource.value)
            _com.call(self._duplication, _IDXGIOUTPUTDUPLICATION_RELEASE_FRAME, ())

        # 远程桌面、锁屏等会话里复制出来的是一张全黑且没有累计帧的空画面，当作没取到
        if frames == 0 and not image.any():
            self._last = None
            self._hdr = False

            return False

        self._last, self._hdr = image, hdr

        return True

    def _read(self, texture: int) -> tuple[np.ndarray, bool]:
        with self._reader.read(texture) as (pixels, row_pitch, width, height, fmt):
            white_level = _hdr.display_color(self._device_name).white_level
            image, hdr = _d3d.to_rgb(pixels, row_pitch, width, height, fmt, white_level)

        return self._rotate(image), hdr

    def _rotate(self, image: np.ndarray) -> np.ndarray:
        """竖屏显示器复制出来的是未旋转的画面，转回来才和屏幕坐标对得上。"""
        if self._rotation == _ROTATION_90:
            return np.ascontiguousarray(np.rot90(image, k=3))

        if self._rotation == _ROTATION_180:
            return np.ascontiguousarray(np.rot90(image, k=2))

        if self._rotation == _ROTATION_270:
            return np.ascontiguousarray(np.rot90(image, k=1))

        return image


def grab(point: tuple[int, int] = (0, 0), timeout_ms: int | None = None) -> tuple[np.ndarray, tuple[int, int], bool]:
    """抓 point 所在显示器的画面，同一个显示器复用已有会话。"""
    return _session(point).grab(timeout_ms)


def grab_screen(timeout_ms: int | None = None) -> tuple[np.ndarray, tuple[int, int], bool]:
    """抓主显示器的整屏画面，返回画面、画面左上角的屏幕坐标与画面是否来自 HDR。"""
    width = win32api.GetSystemMetrics(0)
    height = win32api.GetSystemMetrics(1)

    if width <= 0 or height <= 0:
        raise RuntimeError("读不到主显示器的尺寸")

    return grab((width // 2, height // 2), timeout_ms)


_sessions: dict[tuple[int, int], Duplication] = {}


def _session(point: tuple[int, int]) -> Duplication:
    for duplication in _sessions.values():
        if duplication.contains(point):
            return duplication

    duplication = Duplication(point)
    _sessions[duplication.origin] = duplication

    return duplication


def close() -> None:
    """释放所有桌面复制会话。"""
    for duplication in _sessions.values():
        duplication.close()

    _sessions.clear()
