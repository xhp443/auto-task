"""罗技 G HUB 虚拟总线驱动键鼠注入。

协议来自 https://github.com/CangShui/lghub-api ：

- `IOCTL_ADD_DEVICE`（0x2A2040）创建缺失的虚拟输入设备；新版 G HUB 默认不建虚拟鼠标，
  不先创建的话鼠标报告会返回成功但光标不动。
- `IOCTL_PLAY_MOUSEMOVE`（0x2A2010）发送 8 字节鼠标报告（按键、相对位移、滚轮）。
- `IOCTL_PLAY_KEYBOARD`（0x2A200C）发送 8 字节 HID boot 键盘报告。

事件由虚拟 HID 设备发出，系统看来与真实硬件一致（不带 `LLKHF_INJECTED` 标记），
游戏与 Raw Input 程序也能收到。前提是本机已安装并正在运行 Logitech G HUB。
"""

import atexit
import contextlib
import ctypes
import struct
import time
import winreg
from ctypes import wintypes

# 兜底设备路径；正常情况下由 `discover_device_path()` 从注册表动态定位
DEVICE_PATH = r"\\?\ROOT#SYSTEM#0001#{1abc05c0-c378-41b9-9cef-df1aba82b015}"

IOCTL_PLAY_MOUSEMOVE = 0x2A2010
IOCTL_PLAY_KEYBOARD = 0x2A200C
IOCTL_ADD_DEVICE = 0x2A2040

DEV_TYPE_KEYBOARD = 0x6B
DEV_TYPE_MOUSE = 0x6D

# ERROR_INVALID_PARAMETER：创建虚拟设备时表示「设备已存在」，属正常结果
_ALREADY_EXISTS = 87

GENERIC_WRITE = 0x40000000
FILE_SHARE_READ = 0x1
FILE_SHARE_WRITE = 0x2
OPEN_EXISTING = 3

_INVALID_HANDLE = ctypes.c_void_p(-1).value

# 鼠标按键位（报告第 0 字节）
BTN_LEFT = 1
BTN_RIGHT = 2
BTN_MIDDLE = 4
BTN_X1 = 8
BTN_X2 = 16

# HID 键盘修饰键 usage：0xE0~0xE7，报告里的修饰位正好是 1 << (usage - 0xE0)
MODIFIER_USAGES = frozenset(range(0xE0, 0xE8))
USAGE_LEFT_SHIFT = 0xE1

# 滚轮每一格之间的间隔，太密集时部分程序会漏掉
WHEEL_INTERVAL = 0.01

_k32 = ctypes.WinDLL("kernel32", use_last_error=True)
_k32.CreateFileW.restype = wintypes.HANDLE
_k32.CreateFileW.argtypes = [
    wintypes.LPCWSTR,
    wintypes.DWORD,
    wintypes.DWORD,
    ctypes.c_void_p,
    wintypes.DWORD,
    wintypes.DWORD,
    wintypes.HANDLE,
]
_k32.DeviceIoControl.restype = wintypes.BOOL
_k32.DeviceIoControl.argtypes = [
    wintypes.HANDLE,
    wintypes.DWORD,
    ctypes.c_void_p,
    wintypes.DWORD,
    ctypes.c_void_p,
    wintypes.DWORD,
    ctypes.POINTER(wintypes.DWORD),
    ctypes.c_void_p,
]
_k32.CloseHandle.argtypes = [wintypes.HANDLE]


def _enum_subkeys(hive: int, path: str) -> list[str]:
    """枚举注册表键下的子键名，读不到时返回空列表。"""
    names: list[str] = []

    try:
        with winreg.OpenKey(hive, path) as key:
            index = 0

            while True:
                try:
                    names.append(winreg.EnumKey(key, index))
                except OSError:
                    break

                index += 1
    except OSError:
        pass

    return names


def discover_device_path() -> str | None:
    """在注册表里定位罗技虚拟总线设备，返回可打开的接口路径，找不到返回 `None`。

    先按 HardwareID 找出 `root\\LGHUBVirtualBus` 实例，再在 DeviceClasses 里找挂在这个
    实例上的接口；设备实例号与接口 GUID 都可能随驱动更新变化，所以不写死。
    """
    instance: str | None = None
    root = r"SYSTEM\CurrentControlSet\Enum\ROOT"

    try:
        for enumerator in _enum_subkeys(winreg.HKEY_LOCAL_MACHINE, root):
            base = f"{root}\\{enumerator}"

            for sub in _enum_subkeys(winreg.HKEY_LOCAL_MACHINE, base):
                try:
                    with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, f"{base}\\{sub}") as key:
                        hardware = winreg.QueryValueEx(key, "HardwareID")[0]
                except OSError:
                    continue

                joined = " ".join(hardware).lower() if isinstance(hardware, list) else str(hardware).lower()

                if "lghubvirtualbus" in joined:
                    instance = f"ROOT\\{enumerator}\\{sub}"
                    break

            if instance is not None:
                break
    except OSError:
        return None

    if instance is None:
        return None

    normalized = instance.replace("\\", "#").lower()
    classes = r"SYSTEM\CurrentControlSet\Control\DeviceClasses"
    candidates: list[str] = []

    for guid in _enum_subkeys(winreg.HKEY_LOCAL_MACHINE, classes):
        for sub in _enum_subkeys(winreg.HKEY_LOCAL_MACHINE, f"{classes}\\{guid}"):
            if normalized in sub.lower():
                candidates.append("\\\\?\\" + sub.replace("##?#", "", 1))

    # 优先历史上用过的 GUID，其次任意能打开的接口
    candidates.sort(key=lambda path: 0 if "1abc05c0-c378-41b9-9cef-df1aba82b015" in path.lower() else 1)

    for path in candidates:
        handle = _open_device(path)

        if _valid_handle(handle):
            _k32.CloseHandle(handle)

            return path

    return candidates[0] if candidates else None


def _open_device(path: str) -> int | None:
    return _k32.CreateFileW(
        path,
        GENERIC_WRITE,
        FILE_SHARE_READ | FILE_SHARE_WRITE,
        None,
        OPEN_EXISTING,
        0,
        None,
    )


def _valid_handle(handle: int | None) -> bool:
    return bool(handle) and handle != _INVALID_HANDLE and handle != -1


class LghubDevice:
    """打开着的罗技虚拟总线控制设备，同时维护鼠标按键与键盘报告状态。"""

    def __init__(self) -> None:
        path = discover_device_path()

        if path is None:
            raise RuntimeError("未找到罗技 G HUB 虚拟总线驱动：请安装并运行 Logitech G HUB（仅支持 Windows 10/11 x64）")

        handle = _open_device(path)

        if not _valid_handle(handle):
            error = ctypes.get_last_error()

            raise RuntimeError(f"无法打开罗技 G HUB 虚拟总线设备（{path}）：Win32 错误 {error}；请确认 G HUB 正在运行")

        self.path = path
        self.handle: int | None = handle
        self.buttons = 0
        self.mods = 0
        self.keys = [0] * 6

        try:
            self._ensure_device(DEV_TYPE_MOUSE)
            self._ensure_device(DEV_TYPE_KEYBOARD)
        except RuntimeError:
            self.close()
            raise

    def close(self) -> None:
        if self.handle is None:
            return

        with contextlib.suppress(RuntimeError):
            self.reset()

        _k32.CloseHandle(self.handle)
        self.handle = None

    def reset(self) -> None:
        """把还按着的键鼠全部松开，避免脚本中断后按键卡住。"""
        self.buttons = 0
        self.mods = 0
        self.keys = [0] * 6
        self._mouse_report()
        self._keyboard_report()

    def _ensure_device(self, dtype: int) -> None:
        """让总线创建虚拟设备；已存在时 Driver 返回错误 87，不算失败。"""
        payload = struct.pack("<II", 8, dtype)
        buf = ctypes.create_string_buffer(payload, len(payload))
        out = ctypes.create_string_buffer(8)
        returned = wintypes.DWORD(0)
        ctypes.set_last_error(0)
        ok = _k32.DeviceIoControl(
            self.handle,
            IOCTL_ADD_DEVICE,
            buf,
            len(payload),
            out,
            len(out),
            ctypes.byref(returned),
            None,
        )

        if ok:
            return

        error = ctypes.get_last_error()

        if error == _ALREADY_EXISTS:
            return

        name = "鼠标" if dtype == DEV_TYPE_MOUSE else "键盘"

        raise RuntimeError(f"无法创建罗技虚拟{name}设备：Win32 错误 {error}")

    def _ioctl(self, code: int, payload: bytes) -> None:
        if self.handle is None:
            raise RuntimeError("罗技 G HUB 驱动设备已关闭")

        buf = ctypes.create_string_buffer(payload, len(payload))
        returned = wintypes.DWORD(0)
        ctypes.set_last_error(0)
        ok = _k32.DeviceIoControl(self.handle, code, buf, len(payload), None, 0, ctypes.byref(returned), None)

        if not ok:
            error = ctypes.get_last_error()

            raise RuntimeError(f"罗技 G HUB 驱动调用失败（IOCTL {code:#x}）：Win32 错误 {error}")

    # ---------------------------------------------------------------- 鼠标
    def _mouse_report(self, *, buttons: int | None = None, dx: int = 0, dy: int = 0, wheel: int = 0) -> None:
        if buttons is None:
            buttons = self.buttons

        payload = struct.pack("<BxhhBB", buttons & 0x1F, dx, dy, wheel & 0xFF, 0)
        self._ioctl(IOCTL_PLAY_MOUSEMOVE, payload)

    def move(self, dx: int, dy: int) -> None:
        """相对移动，超过 int16 范围时分多次发送。"""
        dx, dy = int(dx), int(dy)

        while dx or dy:
            step_x = max(-32767, min(32767, dx))
            step_y = max(-32767, min(32767, dy))
            self._mouse_report(dx=step_x, dy=step_y)
            dx -= step_x
            dy -= step_y

    def set_button(self, mask: int, down: bool) -> None:
        self.buttons = (self.buttons | mask) if down else (self.buttons & ~mask)
        self.buttons &= 0x1F
        self._mouse_report()

    def click(self, mask: int = BTN_LEFT, hold: float = 0.02) -> None:
        self.set_button(mask, True)
        time.sleep(hold)
        self.set_button(mask, False)

    def wheel(self, notches: int) -> None:
        """滚动滚轮，正数向上、负数向下。"""
        if notches == 0:
            return

        step = 1 if notches > 0 else -1

        for _ in range(abs(int(notches))):
            self._mouse_report(wheel=step)
            time.sleep(WHEEL_INTERVAL)

    # ---------------------------------------------------------------- 键盘
    def _keyboard_report(self) -> None:
        payload = struct.pack("<BB6B", self.mods, 0, *self.keys)
        self._ioctl(IOCTL_PLAY_KEYBOARD, payload)

    def key_down(self, usage: int) -> None:
        if usage in MODIFIER_USAGES:
            self.mods |= 1 << (usage - 0xE0)
        elif usage not in self.keys:
            try:
                index = self.keys.index(0)
            except ValueError as error:
                raise RuntimeError("罗技虚拟键盘同时最多按 6 个键，请先松开一些按键") from error

            self.keys[index] = usage

        self._keyboard_report()

    def key_up(self, usage: int) -> None:
        if usage in MODIFIER_USAGES:
            self.mods &= ~(1 << (usage - 0xE0)) & 0xFF
        elif usage in self.keys:
            self.keys[self.keys.index(usage)] = 0

        self._keyboard_report()

    def tap(self, usage: int, hold: float = 0.02) -> None:
        self.key_down(usage)
        time.sleep(hold)
        self.key_up(usage)


_device: LghubDevice | None = None


def device() -> LghubDevice:
    """懒加载并复用同一个驱动设备连接。"""
    global _device

    if _device is None:
        _device = LghubDevice()

    return _device


def release() -> None:
    """关闭驱动设备（进程退出时自动调用）。"""
    global _device

    if _device is not None:
        _device.close()
        _device = None


atexit.register(release)
