"""窗口相关工具。"""

import ctypes
import re
from collections.abc import Callable, Iterator
from ctypes import wintypes
from dataclasses import dataclass

import pywintypes
import win32api
import win32con
import win32gui
import win32process

# DWM 的窗口可见区域边界，不含 Win10+ 左右不可见的拖拽边框
_DWMWA_EXTENDED_FRAME_BOUNDS = 9
_dwmapi = ctypes.WinDLL("dwmapi")

_dwmapi.DwmGetWindowAttribute.argtypes = [wintypes.HWND, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD]
_dwmapi.DwmGetWindowAttribute.restype = ctypes.c_long


@dataclass(frozen=True)
class WindowInfo:
    """窗口信息。

    Attributes:
        handle: Win32 窗口句柄。
        title: 窗口标题。
        class_name: 窗口类名。
        pid: 所属进程 ID。
        visible: 窗口当前是否可见。
    """

    handle: int
    title: str
    class_name: str
    pid: int
    visible: bool

    @property
    def rect(self) -> tuple[int, int, int, int]:
        """窗口的屏幕坐标 (left, top, right, bottom)。"""
        return win32gui.GetWindowRect(self.handle)

    @property
    def client_rect(self) -> tuple[int, int, int, int]:
        """客户区的屏幕坐标 (left, top, right, bottom)，物理像素。"""
        return client_rect(self.handle)

    @property
    def center(self) -> tuple[int, int]:
        """窗口中心点的屏幕坐标。"""
        left, top, right, bottom = self.rect

        return (left + right) // 2, (top + bottom) // 2

    def to_client(self, x: float, y: float) -> tuple[int, int]:
        """屏幕坐标 → 客户区坐标。"""
        return win32gui.ScreenToClient(self.handle, (round(x), round(y)))

    def to_screen(self, x: float, y: float) -> tuple[int, int]:
        """客户区坐标 → 屏幕坐标。"""
        return win32gui.ClientToScreen(self.handle, (round(x), round(y)))


@dataclass(frozen=True)
class WindowQuery:
    """窗口查找条件。

    Attributes:
        text: 标题匹配文本，None 表示不限制标题。
        case_sensitive: 匹配标题与类名时是否区分大小写。
        class_name: 类名精确匹配条件，None 表示不限制类名。
        regex: text 是否作为正则表达式匹配。
        visible_only: 是否只查找可见窗口。
    """

    text: str | None = None
    case_sensitive: bool = False
    class_name: str | None = None
    regex: bool = False
    visible_only: bool = True

    def find_windows(self) -> list[WindowInfo]:
        matches = _matcher(self.text, regex=self.regex, case_sensitive=self.case_sensitive)

        return [
            window
            for window in iter_windows()
            if (not self.visible_only or window.visible)
            and _matches_class(window.class_name, self.class_name, self.case_sensitive)
            and matches(window.title)
        ]

    def find_window(self) -> WindowInfo | None:
        for window in self.find_windows():
            return window

        return None


WindowTarget = WindowInfo | int


def client_rect(handle: int) -> tuple[int, int, int, int]:
    """窗口客户区的屏幕坐标 (left, top, right, bottom)。

    进程已开启每显示器 DPI 感知，这里拿到的都是物理像素；窗口最小化或尺寸为 0 时抛错。
    """
    left, top = win32gui.ClientToScreen(handle, (0, 0))
    width, height = win32gui.GetClientRect(handle)[2:]

    if width <= 0 or height <= 0:
        raise RuntimeError(f"窗口 {handle} 的客户区尺寸为 0，可能已经最小化")

    return left, top, left + width, top + height


def frame_bounds(handle: int) -> tuple[int, int, int, int]:
    """窗口可见区域的屏幕坐标 (left, top, right, bottom)，不含 Win10+ 不可见的拖拽边框。

    WGC 捕获的就是这块区域，取不到 DWM 属性时退回 `GetWindowRect`。
    """
    rect = wintypes.RECT()
    result = _dwmapi.DwmGetWindowAttribute(
        handle,
        _DWMWA_EXTENDED_FRAME_BOUNDS,
        ctypes.byref(rect),
        ctypes.sizeof(rect),
    )

    if result == 0 and rect.right > rect.left and rect.bottom > rect.top:
        return rect.left, rect.top, rect.right, rect.bottom

    return win32gui.GetWindowRect(handle)


def handle_of(window: int | WindowInfo | None) -> int:
    """返回校验过的句柄。"""
    handle = getattr(window, "handle", window)

    try:
        hwnd = int(handle)  # type: ignore
    except (TypeError, ValueError) as error:
        raise ValueError(f"无效的窗口句柄：{window!r}") from error

    if not win32gui.IsWindow(hwnd):
        raise ValueError(f"窗口不存在或已关闭：{hwnd}")

    return hwnd


def activate(hwnd: int) -> None:
    """把窗口切到前台。"""
    if win32gui.GetForegroundWindow() == hwnd:
        return

    if win32gui.IsIconic(hwnd):
        win32gui.ShowWindow(hwnd, win32con.SW_RESTORE)

    _foreground(hwnd, attached=False)

    if win32gui.GetForegroundWindow() != hwnd:
        _foreground(hwnd, attached=True)

    if win32gui.GetForegroundWindow() != hwnd:
        raise RuntimeError(f"无法把窗口 {hwnd} 切到前台，前台注入需要目标窗口在前台")


def _matcher(text: str | None, *, regex: bool, case_sensitive: bool) -> Callable[[str], bool]:
    if text is None:
        return lambda _value: True

    if regex:
        pattern = re.compile(text, 0 if case_sensitive else re.IGNORECASE)

        return lambda value: pattern.search(value) is not None

    needle = text if case_sensitive else text.casefold()

    return lambda value: needle in (value if case_sensitive else value.casefold())


def _matches_class(value: str, wanted: str | None, case_sensitive: bool) -> bool:
    if wanted is None:
        return True

    return (value if case_sensitive else value.casefold()) == (wanted if case_sensitive else wanted.casefold())


def describe(handle: int) -> WindowInfo:
    """读取窗口句柄对应的信息。"""
    _, pid = win32process.GetWindowThreadProcessId(handle)

    return WindowInfo(
        handle=handle,
        title=win32gui.GetWindowText(handle),
        # 窗口在读取过程中消失时类名会是 None
        class_name=win32gui.GetClassName(handle) or "",
        pid=pid,
        visible=bool(win32gui.IsWindowVisible(handle)),
    )


def iter_windows() -> Iterator[WindowInfo]:
    """遍历当前所有顶层窗口（Z 序从上到下）。"""
    windows: list[WindowInfo] = []

    def collect(handle: int, _extra: object) -> None:
        try:
            windows.append(describe(handle))
        except win32gui.error:
            # 枚举过程中窗口被关掉了
            pass

    win32gui.EnumWindows(collect, None)

    return iter(windows)


def _foreground(hwnd: int, *, attached: bool) -> None:
    """把窗口提到 Z 序顶部再切前台。

    Args:
        hwnd: 窗口句柄。
        attached: 是否挂到当前前台线程。
    """
    current = win32api.GetCurrentThreadId()
    foreground = win32gui.GetForegroundWindow()
    owner = win32process.GetWindowThreadProcessId(foreground)[0] if foreground else current
    use_attach = attached and owner != current

    if use_attach:
        win32process.AttachThreadInput(current, owner, True)

    try:
        win32gui.BringWindowToTop(hwnd)
        win32gui.SetForegroundWindow(hwnd)
    except pywintypes.error:
        pass
    finally:
        if use_attach:
            win32process.AttachThreadInput(current, owner, False)
