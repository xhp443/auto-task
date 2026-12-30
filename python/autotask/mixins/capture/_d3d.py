"""D3D11 的公共部分：建设备、把纹理读回内存，以及显存像素到 8 位 RGB 的转换。

桌面复制和 WGC 都是先在显存里拿到一张纹理，再拷到暂存纹理映射到内存读出来，像素格式与 HDR 处理也放在这里，两边共用。
"""

import ctypes
from collections.abc import Generator
from contextlib import contextmanager
from ctypes import POINTER, Structure, byref, c_int, c_uint, c_void_p

import numpy as np

from . import _com, _hdr

_D3D_DRIVER_TYPE_UNKNOWN = 0
_D3D_DRIVER_TYPE_HARDWARE = 1
_D3D11_CREATE_DEVICE_BGRA_SUPPORT = 0x20
_D3D11_SDK_VERSION = 7
_D3D11_USAGE_STAGING = 3
_D3D11_CPU_ACCESS_READ = 0x20000
_D3D11_MAP_READ = 1

# DXGI_FORMAT；WGC 帧池的 DirectXPixelFormat 用的也是同一套取值
FORMAT_R16G16B16A16_FLOAT = 10
FORMAT_R10G10B10A2_UNORM = 24
FORMAT_R8G8B8A8_UNORM = 28
FORMAT_R8G8B8A8_UNORM_SRGB = 29
FORMAT_B8G8R8A8_UNORM = 87
FORMAT_B8G8R8X8_UNORM = 88

# vtable 下标：IUnknown 占 0~2，之后按接口声明顺序排列
_ID3D11DEVICE_CREATE_TEXTURE2D = 5
_ID3D11DEVICECONTEXT_MAP = 14
_ID3D11DEVICECONTEXT_UNMAP = 15
_ID3D11DEVICECONTEXT_COPY_RESOURCE = 47
_ID3D11TEXTURE2D_GET_DESC = 10

IID_ID3D11Texture2D = _com.guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c")
IID_IDXGIDevice = _com.guid("54ec77fa-1377-44e6-8c32-88fd5f44c84c")

_d3d11 = ctypes.WinDLL("d3d11", use_last_error=True)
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
_d3d11.D3D11CreateDevice.restype = _com.HRESULT


class TextureDesc(Structure):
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


class MappedSubresource(Structure):
    _fields_ = [("pData", c_void_p), ("RowPitch", c_uint), ("DepthPitch", c_uint)]


def create_device(adapter: int | None = None) -> tuple[int, int]:
    """创建一个 D3D11 设备，返回（设备, 上下文）；指定 adapter 可以让设备与输出落在同一块显卡上。"""
    device = c_void_p()
    context = c_void_p()
    level = c_int()

    _com.check(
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
        raise RuntimeError("D3D11 设备创建成功但没有返回设备")

    return _com.require(device.value, "D3D11CreateDevice"), _com.require(context.value, "D3D11CreateDevice")


class TextureReader:
    """把 D3D11 纹理拷到同尺寸的暂存纹理再映射到内存，供 CPU 读取。"""

    def __init__(self, device: int, context: int) -> None:
        self._device = device
        self._context = context
        self._staging = 0
        self._key: tuple[int, int, int] | None = None

    @contextmanager
    def read(self, texture: int) -> Generator[tuple[np.ndarray, int, int, int, int], None, None]:
        """读一张纹理，产出（像素字节视图, 行间距, 宽, 高, 格式）。

        像素视图直接指向映射进来的显存，只能在这段 with 里用。
        """
        desc = TextureDesc()
        _com.void_call(texture, _ID3D11TEXTURE2D_GET_DESC, (POINTER(TextureDesc),), byref(desc))

        if desc.Width == 0 or desc.Height == 0:
            raise RuntimeError("读到的纹理尺寸是 0")

        self._ensure_staging(desc)
        _com.void_call(
            self._context,
            _ID3D11DEVICECONTEXT_COPY_RESOURCE,
            (c_void_p, c_void_p),
            c_void_p(self._staging),
            c_void_p(texture),
        )

        mapped = MappedSubresource()
        _com.check(
            _com.call(
                self._context,
                _ID3D11DEVICECONTEXT_MAP,
                (c_void_p, c_uint, c_uint, c_uint, POINTER(MappedSubresource)),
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
                raise RuntimeError("映射显存返回了空指针")

            buffer = (ctypes.c_ubyte * (mapped.RowPitch * desc.Height)).from_address(mapped.pData)

            yield np.frombuffer(buffer, dtype=np.uint8), mapped.RowPitch, desc.Width, desc.Height, desc.Format
        finally:
            _com.call(self._context, _ID3D11DEVICECONTEXT_UNMAP, (c_void_p, c_uint), c_void_p(self._staging), 0)

    def close(self) -> None:
        _com.release(self._staging)
        self._staging = 0
        self._key = None

    def _ensure_staging(self, desc: TextureDesc) -> None:
        key = (desc.Width, desc.Height, desc.Format)

        if key == self._key:
            return

        _com.release(self._staging)

        staging = TextureDesc()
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
        _com.check(
            _com.call(
                self._device,
                _ID3D11DEVICE_CREATE_TEXTURE2D,
                (POINTER(TextureDesc), c_void_p, POINTER(c_void_p)),
                byref(staging),
                None,
                byref(texture),
            ),
            "CreateTexture2D",
        )

        self._staging = _com.require(texture.value, "CreateTexture2D")
        self._key = key


def to_rgb(
    pixels: np.ndarray,
    row_pitch: int,
    width: int,
    height: int,
    fmt: int,
    white_level: int,
) -> tuple[np.ndarray, bool]:
    """把显存里的像素转成 H×W×3 的 8 位 RGB，返回画面与画面是否来自 HDR。"""
    if fmt in (FORMAT_B8G8R8A8_UNORM, FORMAT_B8G8R8X8_UNORM):
        plane = pixels[: row_pitch * height].reshape(height, row_pitch)

        # BGRA → RGB
        return np.ascontiguousarray(plane[:, : width * 4].reshape(height, width, 4)[:, :, 2::-1]), False

    if fmt in (FORMAT_R8G8B8A8_UNORM, FORMAT_R8G8B8A8_UNORM_SRGB):
        plane = pixels[: row_pitch * height].reshape(height, row_pitch)

        # sRGB 纹理读出来已经是编码过的值，直接当 RGB 用
        return np.ascontiguousarray(plane[:, : width * 4].reshape(height, width, 4)[:, :, :3]), False

    if fmt == FORMAT_R16G16B16A16_FLOAT:
        stride = row_pitch // 2
        plane = pixels[: row_pitch * height].view(np.float16).reshape(height, stride)
        linear = plane[:, : width * 4].reshape(height, width, 4)[:, :, :3]

        return _hdr.tone_map(linear, white_level), True

    if fmt == FORMAT_R10G10B10A2_UNORM:
        stride = row_pitch // 4
        packed = pixels[: row_pitch * height].view(np.uint32).reshape(height, stride)
        value = packed[:, :width]
        rgb = np.stack([(value >> 20) & 0x3FF, (value >> 10) & 0x3FF, value & 0x3FF], axis=-1)

        return (rgb >> 2).astype(np.uint8), False

    raise RuntimeError(f"不支持的像素格式：{fmt}")
