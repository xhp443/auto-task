"""桌面复制（DXGI Desktop Duplication）截图。

限制：抓的是目标窗口所在显示器的整屏画面，被遮挡的窗口也在里面、抓不到窗口自身内容，
不包含鼠标指针，锁屏、UAC 安全桌面与被保护内容会被系统拒绝（`DXGI_ERROR_ACCESS_LOST`）。
"""

import ctypes
import uuid
from ctypes import POINTER, Structure, byref, c_int, c_long, c_uint, c_ulong, c_void_p

import numpy as np
import win32api

_HRESULT = c_long
_DXGI_ERROR_NOT_FOUND = 0x887A0002
_DXGI_ERROR_ACCESS_LOST = 0x887A0026
_DXGI_ERROR_WAIT_TIMEOUT = 0x887A0027
_DXGI_ERROR_INVALID_CALL = 0x887A0001

_D3D_DRIVER_TYPE_UNKNOWN = 0
_D3D_DRIVER_TYPE_HARDWARE = 1
_D3D11_CREATE_DEVICE_BGRA_SUPPORT = 0x20
_D3D11_SDK_VERSION = 7
_D3D11_USAGE_STAGING = 3
_D3D11_CPU_ACCESS_READ = 0x20000
_D3D11_MAP_READ = 1

# DXGI_FORMAT
_FORMAT_R16G16B16A16_FLOAT = 10
_FORMAT_R10G10B10A2_UNORM = 24
_FORMAT_R8G8B8A8_UNORM = 28
_FORMAT_R8G8B8A8_UNORM_SRGB = 29
_FORMAT_B8G8R8A8_UNORM = 87
_FORMAT_B8G8R8X8_UNORM = 88

# DXGI_MODE_ROTATION
_ROTATION_90 = 2
_ROTATION_180 = 3
_ROTATION_270 = 4

# 一帧最多等这么久；超时说明画面没变化，复用上一帧
_FRAME_TIMEOUT_MS = 200
# 刚开始复制时第一帧经常是空帧，要多等几轮才出真实画面
_FIRST_ATTEMPTS = 10

_d3d11 = ctypes.WinDLL("d3d11", use_last_error=True)
_dxgi = ctypes.WinDLL("dxgi", use_last_error=True)

_d3d11.D3D11CreateDevice.argtypes = [
    c_void_p,
    c_int,
    c_void_p,
    c_uint,
    POINTER(c_int),
    c_uint,
    c_uint,
    POINTER(c_void_p),
    POINTER(c_int),
    POINTER(c_void_p),
]
_d3d11.D3D11CreateDevice.restype = _HRESULT
_dxgi.CreateDXGIFactory1.argtypes = [c_void_p, POINTER(c_void_p)]
_dxgi.CreateDXGIFactory1.restype = _HRESULT


class _GUID(Structure):
    _fields_ = [
        ("Data1", c_uint),
        ("Data2", ctypes.c_ushort),
        ("Data3", ctypes.c_ushort),
        ("Data4", ctypes.c_ubyte * 8),
    ]


def _guid(text: str) -> _GUID:
    """GUID 的内存布局就是 UUID 的小端字节序。"""
    return _GUID.from_buffer_copy(uuid.UUID(text).bytes_le)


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


class _TEXTURE2D_DESC(Structure):
    _fields_ = [
        ("Width", c_uint),
        ("Height", c_uint),
        ("MipLevels", c_uint),
        ("ArraySize", c_uint),
        ("Format", c_uint),
        ("SampleCount", c_uint),
        ("SampleQuality", c_uint),
        ("Usage", c_uint),
        ("BindFlags", c_uint),
        ("CPUAccessFlags", c_uint),
        ("MiscFlags", c_uint),
    ]


class _MAPPED_SUBRESOURCE(Structure):
    _fields_ = [("pData", c_void_p), ("RowPitch", c_uint), ("DepthPitch", c_uint)]


class _FRAME_INFO(Structure):
    """`DXGI_OUTDUPL_FRAME_INFO` 里的时间戳与矩形这里用不到，留成不透明缓冲区。"""

    _fields_ = [("_data", ctypes.c_ubyte * 64)]


_IID_IDXGIDevice = _guid("54ec77fa-1377-44e6-8c32-88fd5f44c84c")
_IID_IDXGIOutput1 = _guid("00cddea8-939b-4b83-a340-a685226666cc")
_IID_ID3D11Texture2D = _guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c")
_IID_IDXGIFactory1 = _guid("770aae78-f26f-4dba-a829-253c83d1b387")

# vtable 下标：IUnknown 占 0~2，之后按接口声明顺序排列
_QUERY_INTERFACE = 0
_RELEASE = 2
_IDXGIFACTORY_ENUM_ADAPTERS1 = 12
_IDXGIADAPTER_ENUM_OUTPUTS = 7
_IDXGIOUTPUT_GET_DESC = 7
_IDXGIOUTPUT1_DUPLICATE_OUTPUT = 22
_IDXGIOUTPUTDUPLICATION_ACQUIRE_NEXT_FRAME = 8
_IDXGIOUTPUTDUPLICATION_RELEASE_FRAME = 14
_ID3D11DEVICE_CREATE_TEXTURE2D = 5
# ID3D11DeviceContext：IUnknown(0~2) + ID3D11DeviceChild(3~6) 之后才是自己的方法
_ID3D11DEVICECONTEXT_MAP = 14
_ID3D11DEVICECONTEXT_UNMAP = 15
_ID3D11DEVICECONTEXT_COPY_RESOURCE = 47
_ID3D11TEXTURE2D_GET_DESC = 10


def _mask(hr: int) -> int:
    """HRESULT 是有符号的，比较前统一按 32 位无符号看。"""
    return hr & 0xFFFFFFFF


def _check(hr: int, action: str) -> None:
    if _mask(hr) != 0:
        raise RuntimeError(f"桌面复制失败：{action} 返回 HRESULT {_mask(hr):#010x}")


def _method(pointer: int, index: int, argtypes: tuple[type, ...], restype: type | None = _HRESULT):
    prototype = ctypes.WINFUNCTYPE(restype, c_void_p, *argtypes)
    vtable = ctypes.cast(pointer, POINTER(POINTER(c_void_p))).contents

    return prototype(vtable[index])


def _call(pointer: int, index: int, argtypes: tuple[type, ...], *args: object) -> int:
    return _method(pointer, index, argtypes)(pointer, *args)


def _void_call(pointer: int, index: int, argtypes: tuple[type, ...], *args: object) -> None:
    """返回 void 的 COM 方法，不能像 HRESULT 那样检查返回值。"""
    _method(pointer, index, argtypes, None)(pointer, *args)


def _release(pointer: int | None) -> None:
    if pointer:
        _method(pointer, _RELEASE, (), c_ulong)(pointer)


def _require(value: int | None, action: str) -> int:
    """COM 调用成功时也保证拿到接口指针，否则说明对象已经失效。"""
    if not value:
        raise RuntimeError(f"桌面复制失败：{action} 没有返回接口")

    return value


def _query_interface(pointer: int, iid: _GUID) -> int:
    out = c_void_p()
    iid_pointer = ctypes.cast(byref(iid), c_void_p)

    _check(_call(pointer, _QUERY_INTERFACE, (c_void_p, POINTER(c_void_p)), iid_pointer, byref(out)), "QueryInterface")

    if not out.value:
        raise RuntimeError("桌面复制失败：QueryInterface 没有返回接口")

    return out.value


def _create_device(adapter: int | None) -> tuple[int, int]:
    """创建 D3D11 设备；指定 adapter 可以让设备与输出落在同一块显卡上。"""
    device = c_void_p()
    context = c_void_p()
    level = c_int()

    _check(
        _d3d11.D3D11CreateDevice(
            c_void_p(adapter) if adapter else None,
            _D3D_DRIVER_TYPE_UNKNOWN if adapter else _D3D_DRIVER_TYPE_HARDWARE,
            None,
            _D3D11_CREATE_DEVICE_BGRA_SUPPORT,
            None,
            0,
            _D3D11_SDK_VERSION,
            byref(device),
            byref(level),
            byref(context),
        ),
        "D3D11CreateDevice",
    )

    if not device.value or not context.value:
        raise RuntimeError("桌面复制失败：D3D11 设备创建成功但没有返回设备")

    return _require(device.value, "D3D11CreateDevice"), _require(context.value, "D3D11CreateDevice")


def _outputs() -> list[tuple[int, int, _OUTPUT_DESC]]:
    """列出所有接到桌面的输出，元素为（adapter, output, 描述）。"""
    factory = c_void_p()
    iid_factory = ctypes.cast(byref(_IID_IDXGIFactory1), c_void_p)

    _check(_dxgi.CreateDXGIFactory1(iid_factory, byref(factory)), "CreateDXGIFactory1")

    found: list[tuple[int, int, _OUTPUT_DESC]] = []
    factory_ptr = _require(factory.value, "CreateDXGIFactory1")

    try:
        index = 0

        while True:
            adapter = c_void_p()
            hr = _call(factory_ptr, _IDXGIFACTORY_ENUM_ADAPTERS1, (c_uint, POINTER(c_void_p)), index, byref(adapter))

            if _mask(hr) == _DXGI_ERROR_NOT_FOUND:
                break

            _check(hr, "EnumAdapters1")

            adapter_ptr = _require(adapter.value, "EnumAdapters1")

            try:
                found.extend(_adapter_outputs(adapter_ptr))
            except RuntimeError:
                _release(adapter_ptr)
                raise

            index += 1
    finally:
        _release(factory_ptr)

    return found


def _adapter_outputs(adapter: int) -> list[tuple[int, int, _OUTPUT_DESC]]:
    outputs: list[tuple[int, int, _OUTPUT_DESC]] = []
    index = 0

    while True:
        output = c_void_p()
        hr = _call(adapter, _IDXGIADAPTER_ENUM_OUTPUTS, (c_uint, POINTER(c_void_p)), index, byref(output))

        if _mask(hr) == _DXGI_ERROR_NOT_FOUND:
            return outputs

        _check(hr, "EnumOutputs")

        output_ptr = _require(output.value, "EnumOutputs")
        desc = _OUTPUT_DESC()
        _check(_call(output_ptr, _IDXGIOUTPUT_GET_DESC, (POINTER(_OUTPUT_DESC),), byref(desc)), "IDXGIOutput::GetDesc")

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
            _release(output)

        raise RuntimeError(f"没有显示器包含坐标 {point}，桌面复制只能抓已接入的显示器")

    for index, (_adapter, output, _desc) in enumerate(outputs):
        if index != chosen:
            _release(output)

    return outputs[chosen]


def _to_rgb(raw: bytes, row_pitch: int, width: int, height: int, fmt: int) -> tuple[np.ndarray, bool]:
    """把显存里的像素转成 RGB，返回画面与是否 HDR。"""
    if fmt in (_FORMAT_B8G8R8A8_UNORM, _FORMAT_B8G8R8X8_UNORM):
        plane = np.frombuffer(raw, np.uint8, count=row_pitch * height).reshape(height, row_pitch)

        # BGRA → RGB
        return np.ascontiguousarray(plane[:, : width * 4].reshape(height, width, 4)[:, :, 2::-1]), False

    if fmt in (_FORMAT_R8G8B8A8_UNORM, _FORMAT_R8G8B8A8_UNORM_SRGB):
        plane = np.frombuffer(raw, np.uint8, count=row_pitch * height).reshape(height, row_pitch)

        # sRGB 纹理读出来已经是编码过的值，直接当 RGB 用
        return np.ascontiguousarray(plane[:, : width * 4].reshape(height, width, 4)[:, :, :3]), False

    if fmt == _FORMAT_R16G16B16A16_FLOAT:
        stride = row_pitch // 2
        plane = np.frombuffer(raw, np.float16, count=stride * height).reshape(height, stride)

        return _tone_map(plane[:, : width * 4].reshape(height, width, 4)[:, :, :3].astype(np.float32)), True

    if fmt == _FORMAT_R10G10B10A2_UNORM:
        packed = np.frombuffer(raw, np.uint32, count=(row_pitch // 4) * height).reshape(height, row_pitch // 4)
        value = packed[:, :width]
        rgb = np.stack([(value >> 20) & 0x3FF, (value >> 10) & 0x3FF, value & 0x3FF], axis=-1)

        return (rgb >> 2).astype(np.uint8), False

    raise RuntimeError(f"桌面复制返回了不支持的像素格式：{fmt}")


def _tone_map(linear: np.ndarray) -> np.ndarray:
    """scRGB 线性浮点 → 8 位 sRGB。

    1.0 对应参考白（80 尼特），高光可以远超 1：先用 Reinhard 压回 0~1 再做 sRGB 编码，
    这样高光不会糊成一片白。
    """
    mapped = linear / (linear + 1.0)
    srgb = np.where(mapped <= 0.0031308, mapped * 12.92, 1.055 * np.power(mapped, 1 / 2.4) - 0.055)

    return (np.clip(srgb, 0.0, 1.0) * 255 + 0.5).astype(np.uint8)


class Duplication:
    """一个显示器的桌面复制会话，可以反复取帧。"""

    def __init__(self, point: tuple[int, int]) -> None:
        self._adapter, self._output, desc = _select(point)
        rect = desc.DesktopCoordinates
        self.origin = (rect.left, rect.top)
        self.bounds = (rect.left, rect.top, rect.right, rect.bottom)
        self._rotation = desc.Rotation
        self._device, self._context = _create_device(self._adapter)
        self._dxgi_device = _query_interface(self._device, _IID_IDXGIDevice)
        self._duplication = self._start()
        self._staging = 0
        self._staging_key: tuple[int, int, int] | None = None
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
        _release(self._staging)
        _release(self._duplication)
        _release(self._dxgi_device)
        _release(self._context)
        _release(self._device)
        _release(self._output)
        _release(self._adapter)

        self._staging = 0
        self._duplication = 0

    def _start(self) -> int:
        output1 = _query_interface(self._output, _IID_IDXGIOutput1)
        duplication = c_void_p()

        try:
            _check(
                _call(
                    output1,
                    _IDXGIOUTPUT1_DUPLICATE_OUTPUT,
                    (c_void_p, POINTER(c_void_p)),
                    c_void_p(self._dxgi_device),
                    byref(duplication),
                ),
                "DuplicateOutput",
            )
        finally:
            _release(output1)

        if not duplication.value:
            raise RuntimeError("桌面复制失败：DuplicateOutput 没有返回接口")

        return _require(duplication.value, "DuplicateOutput")

    def _restart(self) -> None:
        """锁屏、切换分辨率之后复制会失效，重新开一次。"""
        _release(self._duplication)
        self._duplication = self._start()
        self._last = None

    def _acquire(self, timeout_ms: int = _FRAME_TIMEOUT_MS) -> bool:
        """抓一帧存进 `_last`，画面没变化时返回 False。"""
        info = _FRAME_INFO()
        resource = c_void_p()
        hr = _call(
            self._duplication,
            _IDXGIOUTPUTDUPLICATION_ACQUIRE_NEXT_FRAME,
            (c_uint, POINTER(_FRAME_INFO), POINTER(c_void_p)),
            timeout_ms,
            byref(info),
            byref(resource),
        )
        code = _mask(hr)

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

        _check(hr, "AcquireNextFrame")

        frames = ctypes.c_uint.from_buffer(info, 16).value

        try:
            texture = _query_interface(_require(resource.value, "AcquireNextFrame"), _IID_ID3D11Texture2D)

            try:
                image, hdr = self._read(texture)
            finally:
                _release(texture)
        finally:
            _release(resource.value)
            _call(self._duplication, _IDXGIOUTPUTDUPLICATION_RELEASE_FRAME, ())

        # 远程桌面、锁屏等会话里复制出来的是一张全黑且没有累计帧的空画面，当作没取到
        if frames == 0 and not image.any():
            self._last = None
            self._hdr = False

            return False

        self._last, self._hdr = image, hdr

        return True

    def _read(self, texture: int) -> tuple[np.ndarray, bool]:
        desc = _TEXTURE2D_DESC()
        _void_call(texture, _ID3D11TEXTURE2D_GET_DESC, (POINTER(_TEXTURE2D_DESC),), byref(desc))

        if desc.Width == 0 or desc.Height == 0:
            raise RuntimeError("桌面复制失败：读到的桌面纹理尺寸是 0")

        self._ensure_staging(desc)

        _void_call(
            self._context,
            _ID3D11DEVICECONTEXT_COPY_RESOURCE,
            (c_void_p, c_void_p),
            c_void_p(self._staging),
            c_void_p(texture),
        )

        mapped = _MAPPED_SUBRESOURCE()
        _check(
            _call(
                self._context,
                _ID3D11DEVICECONTEXT_MAP,
                (c_void_p, c_uint, c_uint, c_uint, POINTER(_MAPPED_SUBRESOURCE)),
                c_void_p(self._staging),
                0,
                _D3D11_MAP_READ,
                0,
                byref(mapped),
            ),
            "Map",
        )

        try:
            if not mapped.pData:
                raise RuntimeError("桌面复制失败：映射显存返回了空指针")

            raw = ctypes.string_at(mapped.pData, mapped.RowPitch * desc.Height)
            image, hdr = _to_rgb(raw, mapped.RowPitch, desc.Width, desc.Height, desc.Format)
        finally:
            _call(self._context, _ID3D11DEVICECONTEXT_UNMAP, (c_void_p, c_uint), c_void_p(self._staging), 0)

        return self._rotate(image), hdr

    def _ensure_staging(self, desc: _TEXTURE2D_DESC) -> None:
        key = (desc.Width, desc.Height, desc.Format)

        if key == self._staging_key:
            return

        _release(self._staging)

        staging = _TEXTURE2D_DESC()
        staging.Width = desc.Width
        staging.Height = desc.Height
        staging.MipLevels = 1
        staging.ArraySize = 1
        staging.Format = desc.Format
        staging.SampleCount = 1
        staging.SampleQuality = 0
        staging.Usage = _D3D11_USAGE_STAGING
        staging.BindFlags = 0
        staging.CPUAccessFlags = _D3D11_CPU_ACCESS_READ
        staging.MiscFlags = 0

        texture = c_void_p()
        _check(
            _call(
                self._device,
                _ID3D11DEVICE_CREATE_TEXTURE2D,
                (POINTER(_TEXTURE2D_DESC), c_void_p, POINTER(c_void_p)),
                byref(staging),
                None,
                byref(texture),
            ),
            "CreateTexture2D",
        )

        if not texture.value:
            raise RuntimeError("桌面复制失败：创建暂存纹理没有返回接口")

        self._staging = _require(texture.value, "CreateTexture2D")
        self._staging_key = key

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
