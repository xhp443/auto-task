"""显示器的 HDR 状态和 SDR 白电平，以及 scRGB 浮点到 8 位 sRGB 的转换。

屏幕上的 HDR 画面是 scRGB 线性的 FP16：1.0 是 80 尼特，而 SDR 的白色是 Windows 设置里的「SDR 内容亮度」。
两者不是一回事，直接把 scRGB 当线性 RGB 用会整体偏灰，所以都要先按显示器的 SDR 白电平归一再编码。
"""

import ctypes
import time
from ctypes import POINTER, Structure, byref, c_int, c_long, c_uint, c_void_p
from dataclasses import dataclass

import numpy as np

# DisplayConfig：查显示器是否开着 HDR，以及它的 SDR 白电平
_QDC_ONLY_ACTIVE_PATHS = 2
_GET_SOURCE_NAME = 1
_GET_ADVANCED_COLOR_INFO = 9
_GET_SDR_WHITE_LEVEL = 11
# 高级颜色信息里的位：bit0 支持、bit1 已开启
_ADVANCED_COLOR_ENABLED = 0b10
# 白电平的单位是 80 尼特的千分之一，比如 1000 是 80 尼特、2500 是 200 尼特
_DEFAULT_WHITE_LEVEL = 2500
# 用户可能随时开关 HDR 或拖「SDR 内容亮度」滑块，缓存一小会儿就够
_TTL = 2.0
# float16 的位模式一共这么多种
_FP16_CODES = 65536
# 白电平的查找表只留最近几张
_LUT_CACHE_SIZE = 4


class _LUID(Structure):
    _fields_ = [("LowPart", c_uint), ("HighPart", c_long)]


class _DISPLAYCONFIG_RATIONAL(Structure):
    _fields_ = [("Numerator", c_uint), ("Denominator", c_uint)]


class _PATH_SOURCE_INFO(Structure):
    _fields_ = [
        ("adapterId", _LUID),
        ("id", c_uint),
        ("modeInfoIdx", c_uint),
        ("statusFlags", c_uint),
    ]


class _PATH_TARGET_INFO(Structure):
    _fields_ = [
        ("adapterId", _LUID),
        ("id", c_uint),
        ("modeInfoIdx", c_uint),
        ("outputTechnology", c_uint),
        ("rotation", c_uint),
        ("scaling", c_uint),
        ("refreshRate", _DISPLAYCONFIG_RATIONAL),
        ("scanLineOrdering", c_uint),
        ("targetAvailable", c_int),
        ("statusFlags", c_uint),
    ]


class _PATH_INFO(Structure):
    _fields_ = [
        ("sourceInfo", _PATH_SOURCE_INFO),
        ("targetInfo", _PATH_TARGET_INFO),
        ("flags", c_uint),
    ]


class _MODE_INFO(Structure):
    """显示模式的联合体这里用不到，只关心它占多少空间。"""

    _fields_ = [("_data", ctypes.c_ubyte * 64)]


class _DEVICE_INFO_HEADER(Structure):
    _fields_ = [("type", c_uint), ("size", c_uint), ("adapterId", _LUID), ("id", c_uint)]


class _SOURCE_DEVICE_NAME(Structure):
    _fields_ = [("header", _DEVICE_INFO_HEADER), ("viewGdiDeviceName", ctypes.c_wchar * 32)]


class _ADVANCED_COLOR_INFO(Structure):
    _fields_ = [
        ("header", _DEVICE_INFO_HEADER),
        ("value", c_uint),
        ("colorEncoding", c_uint),
        ("bitsPerColorChannel", c_uint),
    ]


class _SDR_WHITE_LEVEL(Structure):
    _fields_ = [("header", _DEVICE_INFO_HEADER), ("SDRWhiteLevel", c_uint)]


_user32 = ctypes.WinDLL("user32", use_last_error=True)
_user32.GetDisplayConfigBufferSizes.argtypes = [c_uint, POINTER(c_uint), POINTER(c_uint)]
_user32.GetDisplayConfigBufferSizes.restype = c_long
_user32.QueryDisplayConfig.argtypes = [
    c_uint,
    POINTER(c_uint),
    POINTER(_PATH_INFO),
    POINTER(c_uint),
    POINTER(_MODE_INFO),
    c_void_p,
]
_user32.QueryDisplayConfig.restype = c_long
_user32.DisplayConfigGetDeviceInfo.argtypes = [POINTER(_DEVICE_INFO_HEADER)]
_user32.DisplayConfigGetDeviceInfo.restype = c_long


@dataclass(frozen=True, slots=True)
class DisplayColor:
    """一块显示器的颜色状态。

    Attributes:
        hdr: 显示器是否开着 HDR。
        white_level: SDR 白电平，`1000` 是 80 尼特、`2500` 是 200 尼特。
    """

    hdr: bool
    white_level: int


_SDR_COLOR = DisplayColor(hdr=False, white_level=_DEFAULT_WHITE_LEVEL)
# 显示器颜色按设备名缓存，白电平的查找表按白电平缓存
_colors: dict[str, tuple[float, DisplayColor]] = {}
_luts: dict[int, np.ndarray] = {}


def display_color(device_name: str) -> DisplayColor:
    """查显示器（比如 `\\\\.\\DISPLAY1`）的 HDR 状态与 SDR 白电平，结果缓存一小段时间。

    查不到时按 SDR、200 尼特兜底。
    """
    if not device_name:
        return _SDR_COLOR

    now = time.monotonic()
    cached = _colors.get(device_name)

    if cached is not None and now - cached[0] < _TTL:
        return cached[1]

    color = _query_color(device_name) or _SDR_COLOR
    _colors[device_name] = (now, color)

    return color


def tone_map(plane: np.ndarray, white_level: int) -> np.ndarray:
    """scRGB 浮点（`float16`）→ 8 位 sRGB。

    按 SDR 白电平归一后 SDR 内容能 1:1 还原，超出白色的高光裁成纯白，和系统截图一致。
    直接按 float16 的位模式查表，比每帧对整幅画面做浮点运算快得多。
    """
    return _fp16_lut(white_level)[plane.view(np.uint16)]


def _fp16_lut(white_level: int) -> np.ndarray:
    """建一张「float16 位模式 → 8 位 sRGB」的查找表，按白电平缓存。"""
    cached = _luts.get(white_level)

    if cached is not None:
        return cached

    values = np.arange(_FP16_CODES, dtype=np.uint16).view(np.float16).astype(np.float32)
    # NaN 当黑、无穷大当纯白，别让它们变成奇怪的亮度
    linear = np.nan_to_num(values, nan=0.0, posinf=float(white_level), neginf=0.0)
    scaled = np.clip(linear * (1000.0 / white_level), 0.0, 1.0)
    encoded = np.where(scaled <= 0.0031308, scaled * 12.92, 1.055 * np.power(scaled, 1 / 2.4) - 0.055)
    lut = np.clip(encoded * 255 + 0.5, 0, 255).astype(np.uint8)

    # 用户拖亮度滑块时白电平会一直变，只留最近几张表就够
    if len(_luts) >= _LUT_CACHE_SIZE:
        _luts.clear()

    _luts[white_level] = lut

    return lut


def _query_color(device_name: str) -> DisplayColor | None:
    paths_count = c_uint()
    modes_count = c_uint()

    if _user32.GetDisplayConfigBufferSizes(_QDC_ONLY_ACTIVE_PATHS, byref(paths_count), byref(modes_count)) != 0:
        return None

    paths = (_PATH_INFO * max(paths_count.value, 1))()
    modes = (_MODE_INFO * max(modes_count.value, 1))()

    if (
        _user32.QueryDisplayConfig(_QDC_ONLY_ACTIVE_PATHS, byref(paths_count), paths, byref(modes_count), modes, None)
        != 0
    ):
        return None

    for path in paths[: paths_count.value]:
        if not _matches(_source_name(path.sourceInfo), device_name):
            continue

        # 颜色相关的查询都要用 target 的 adapterId/id，source 那份是查 GDI 设备名用的
        target = path.targetInfo

        return DisplayColor(
            hdr=_hdr_enabled(target),
            white_level=_sdr_white_level(target) or _DEFAULT_WHITE_LEVEL,
        )

    return None


def _matches(view_gdi_device_name: str, device_name: str) -> bool:
    return bool(view_gdi_device_name) and view_gdi_device_name.lower() == device_name.lower()


def _source_name(source: _PATH_SOURCE_INFO) -> str:
    info = _SOURCE_DEVICE_NAME()
    _fill_header(info.header, _GET_SOURCE_NAME, ctypes.sizeof(_SOURCE_DEVICE_NAME), source)

    return "" if _user32.DisplayConfigGetDeviceInfo(byref(info.header)) != 0 else info.viewGdiDeviceName


def _hdr_enabled(target: _PATH_TARGET_INFO) -> bool:
    info = _ADVANCED_COLOR_INFO()
    _fill_header(info.header, _GET_ADVANCED_COLOR_INFO, ctypes.sizeof(_ADVANCED_COLOR_INFO), target)

    if _user32.DisplayConfigGetDeviceInfo(byref(info.header)) != 0:
        return False

    return bool(info.value & _ADVANCED_COLOR_ENABLED)


def _sdr_white_level(target: _PATH_TARGET_INFO) -> int | None:
    info = _SDR_WHITE_LEVEL()
    _fill_header(info.header, _GET_SDR_WHITE_LEVEL, ctypes.sizeof(_SDR_WHITE_LEVEL), target)

    if _user32.DisplayConfigGetDeviceInfo(byref(info.header)) != 0:
        return None

    return int(info.SDRWhiteLevel)


def _fill_header(
    header: _DEVICE_INFO_HEADER,
    query_type: int,
    size: int,
    device: _PATH_SOURCE_INFO | _PATH_TARGET_INFO,
) -> None:
    header.type = query_type
    header.size = size
    header.adapterId = device.adapterId
    header.id = device.id
