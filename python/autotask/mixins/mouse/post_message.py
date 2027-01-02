"""后台鼠标：用窗口消息投递鼠标事件，不需要窗口在前台。

说明：
- 每次鼠标操作期间用 `BlockInput` 屏蔽用户输入，用户点按不会和投递的消息冲突；操作结束立即恢复。
- 点击前如果用户正按着同一个物理按键，会等它松开再投递：按着时程序里的按键状态和投递的消息对不上，点击会失效。
- 点击前先投递 `WM_ACTIVATE(WA_ACTIVE)`，再移动并按下/抬起，兼容依赖激活状态的游戏窗口。
- 滚轮前会用 `SetCursorPos` 把系统指针移到目标位置，因为不少程序按系统光标位置决定滚轮作用对象。
- 部分独占全屏或 Raw Input 程序仍可能忽略投递的鼠标消息。
"""

import ctypes
import time
from collections.abc import Generator
from contextlib import contextmanager
from typing import override

import pywintypes
import win32api
import win32gui

from ._motion import position, steps
from .backend import BaseMouse, MouseButton

WM_ACTIVATE = 0x0006
WM_MOUSEMOVE = 0x0200
WM_LBUTTONDOWN = 0x0201
WM_LBUTTONUP = 0x0202
WM_RBUTTONDOWN = 0x0204
WM_RBUTTONUP = 0x0205
WM_MBUTTONDOWN = 0x0207
WM_MBUTTONUP = 0x0208
WM_MOUSEWHEEL = 0x020A

WA_ACTIVE = 1

MK_LBUTTON = 0x0001
MK_RBUTTON = 0x0002
MK_MBUTTON = 0x0010

# `WM_MOUSEMOVE` 与按键消息之间留一点间隔，让目标先处理移动消息
MOVE_SETTLE = 0.1
# 等用户松开物理按键时的轮询间隔
RELEASE_POLL = 0.01

WHEEL_DELTA = 120

_KEY_DOWN = 0x8000

_DOWN = {"left": WM_LBUTTONDOWN, "middle": WM_MBUTTONDOWN, "right": WM_RBUTTONDOWN}
_UP = {"left": WM_LBUTTONUP, "middle": WM_MBUTTONUP, "right": WM_RBUTTONUP}
_FLAGS = {"left": MK_LBUTTON, "middle": MK_MBUTTON, "right": MK_RBUTTON}
_VK = {"left": 0x01, "middle": 0x04, "right": 0x02}

_user32 = ctypes.WinDLL("user32", use_last_error=True)
_user32.BlockInput.argtypes = [ctypes.c_int]
_user32.BlockInput.restype = ctypes.c_int
_user32.GetAsyncKeyState.argtypes = [ctypes.c_int]
_user32.GetAsyncKeyState.restype = ctypes.c_short


class PostMessageMouse(BaseMouse):
    """绑定到一个窗口句柄的鼠标事件投递器。"""

    def __init__(self, hwnd: int) -> None:
        super().__init__(hwnd)
        self._button: MouseButton | None = None

    @override
    def click(self, x: float, y: float, button: MouseButton = "left") -> None:
        with self._exclusive(button):
            super().click(x, y, button)

    @override
    def mouse_down(self, x: float, y: float, button: MouseButton = "left") -> None:
        with self._exclusive(button):
            super().mouse_down(x, y, button)

    @override
    def mouse_up(self, x: float, y: float, button: MouseButton = "left") -> None:
        with self._exclusive():
            super().mouse_up(x, y, button)

    @override
    def move_to(self, x: float, y: float, duration: float = 0) -> None:
        with self._exclusive():
            super().move_to(x, y, duration)

    @override
    def swipe(
        self,
        from_x: float,
        from_y: float,
        to_x: float,
        to_y: float,
        duration: float = 0.5,
    ) -> None:
        with self._exclusive("left"):
            super().swipe(from_x, from_y, to_x, to_y, duration)

    @override
    def scroll(self, x: float, y: float, count: int = 1) -> None:
        with self._exclusive():
            super().scroll(x, y, count)

    @override
    def _mouse_down(self, x: float, y: float, button: MouseButton = "left") -> None:
        self._activate()
        self._hover(x, y)
        time.sleep(MOVE_SETTLE)
        self._button = button

        self._post(_DOWN[button], _FLAGS[button], self._client_lparam(x, y))

    @override
    def _mouse_up(self, x: float, y: float, button: MouseButton = "left") -> None:
        self._post(_UP[button], 0, self._client_lparam(x, y))
        self._button = None

    @override
    def _move_to(self, x: float, y: float, duration: float) -> None:
        self._move(self._client(*position()), self._client(x, y), duration)

    @override
    def _scroll(self, x: float, y: float, count: int) -> None:
        if count == 0:
            return

        self._activate()
        self._cursor_to(x, y)
        self._hover(x, y)
        time.sleep(MOVE_SETTLE)

        # 正数向下，与滚轮增量的方向相反
        delta = (-WHEEL_DELTA * count) & 0xFFFF

        self._post(WM_MOUSEWHEEL, delta << 16, _lparam(x, y))

    def _cursor_to(self, x: float, y: float) -> None:
        """把系统光标移到屏幕坐标：游戏通常按系统光标位置处理滚轮。"""
        try:
            win32api.SetCursorPos((round(x), round(y)))
        except pywintypes.error as error:
            raise RuntimeError(f"无法把鼠标移到 ({round(x)}, {round(y)})：{error.strerror or error}") from error

    @override
    def _drag(self, from_x: float, from_y: float, to_x: float, to_y: float, duration: float) -> None:
        self._move(self._client(from_x, from_y), self._client(to_x, to_y), duration)

    def _move(self, start: tuple[int, int], end: tuple[int, int], duration: float) -> None:
        """按 `duration` 从起点逐步移到终点，拖动时带上按住的按键。"""
        for px, py in steps(start, end, duration):
            self._post(WM_MOUSEMOVE, self._flags(), _lparam(px, py))

    def _hover(self, x: float, y: float) -> None:
        """先投递一次移动，让依赖悬停状态的消息处理更自然。"""
        self._post(WM_MOUSEMOVE, self._flags(), self._client_lparam(x, y))

    @contextmanager
    def _exclusive(self, button: MouseButton | None = None) -> Generator[None]:
        """操作期间屏蔽用户输入，避免用户点按干扰投递的消息；屏蔽失败时照常执行。"""
        if button is not None:
            self._wait_released(button)

        blocked = bool(_user32.BlockInput(1))

        try:
            yield
        finally:
            if blocked:
                _user32.BlockInput(0)

    def _wait_released(self, button: MouseButton) -> None:
        """等用户松开这个物理按键：按着时程序看到的按键状态和投递的消息对不上，点击会失效。"""
        vk = _VK[button]

        while _user32.GetAsyncKeyState(vk) & _KEY_DOWN:
            time.sleep(RELEASE_POLL)

    def _activate(self) -> None:
        """让窗口认为自己处于激活状态，否则不少游戏会忽略后台鼠标消息。"""
        self._post(WM_ACTIVATE, WA_ACTIVE, 0)

    def _flags(self) -> int:
        return 0 if self._button is None else _FLAGS[self._button]

    def _client(self, x: float, y: float) -> tuple[int, int]:
        try:
            return win32gui.ScreenToClient(self.hwnd, (round(x), round(y)))
        except pywintypes.error as error:
            raise RuntimeError(f"无法换算窗口 {self.hwnd} 的客户区坐标：{error.strerror or error}") from error

    def _client_lparam(self, x: float, y: float) -> int:
        return _lparam(*self._client(x, y))

    def _post(self, message: int, wparam: int, lparam: int) -> None:
        try:
            win32api.PostMessage(self.hwnd, message, wparam, lparam)
        except pywintypes.error as error:
            raise RuntimeError(f"无法向窗口 {self.hwnd} 投递鼠标消息：{error.strerror or error}") from error


def _lparam(x: float, y: float) -> int:
    """把坐标打包成 lParam（低 16 位 x，高 16 位 y，允许负数）。"""
    return (round(x) & 0xFFFF) | ((round(y) & 0xFFFF) << 16)
