"""后台按键：用窗口消息投递按键事件，不需要窗口在前台。

注意：
- 消息投递不会改动真实的键盘状态。依赖 `GetAsyncKeyState` 判断修饰键的程序（部分游戏、DirectInput 程序）可能收不到 `ctrl`/`shift` 的组合效果。
- 文本一律用 `input_text`（走 `WM_CHAR`）。`send_key` 只投递键消息，字符是否出现取决于目标程序是否翻译 `WM_KEYDOWN`，和后续文本混用时顺序也可能被目标的消息循环打乱。
- 有些控件把光标移动、选中、快捷键放在需要焦点的按键处理里，后台只能收到文本。
"""

from typing import override

import pywintypes
import win32api

from ._keys import KeyStroke, parse_combo
from ._text import utf16_units
from .backend import BaseKeyboard

WM_ACTIVATE = 0x0006
WM_KEYDOWN = 0x0100
WM_KEYUP = 0x0101
WM_CHAR = 0x0102
WM_SYSKEYDOWN = 0x0104
WM_SYSKEYUP = 0x0105

WA_ACTIVE = 1

VK_MENU = 0x12
VK_RETURN = 0x0D


class PostMessageKeyboard(BaseKeyboard):
    """绑定到一个窗口句柄的按键发送器。"""

    def __init__(self, hwnd: int) -> None:
        super().__init__(hwnd)
        self._alt = False

    @override
    def send_key(self, combo: str) -> None:
        """敲击一个按键或组合键。"""
        strokes = parse_combo(combo)

        for stroke in strokes:
            self._press(stroke)

        for stroke in reversed(strokes):
            self._release(stroke)

    @override
    def key_down(self, combo: str) -> None:
        """按住按键不松开，组合键会依次按下所有键。"""
        for stroke in parse_combo(combo):
            self._press(stroke)

    @override
    def key_up(self, combo: str) -> None:
        """松开由 `key_down` 按住的按键，组合键按逆序松开。"""
        for stroke in reversed(parse_combo(combo)):
            self._release(stroke)

    @override
    def type_text(self, text: str) -> None:
        self._activate()

        for char in text:
            if char in "\r\n":
                # 编辑框认 CR，另补一次回车键，让多数控件也能换行
                self._post_key(KeyStroke(VK_RETURN), up=False)
                self._post_char(ord("\r"))
                self._post_key(KeyStroke(VK_RETURN), up=True)
                continue

            for unit in utf16_units(char):
                self._post_char(unit)

    def _press(self, stroke: KeyStroke) -> None:
        if stroke.vk == VK_MENU:
            self._alt = True

        self._activate()
        self._post_key(stroke, up=False)

    def _activate(self) -> None:
        """让窗口认为自己处于激活状态，否则不少游戏会忽略后台按键消息。"""
        self._post(WM_ACTIVATE, WA_ACTIVE, 0)

    def _release(self, stroke: KeyStroke) -> None:
        self._post_key(stroke, up=True)

        if stroke.vk == VK_MENU:
            self._alt = False

    def _post_key(self, stroke: KeyStroke, *, up: bool) -> None:
        system = self._alt or stroke.vk == VK_MENU
        message = (WM_SYSKEYUP if up else WM_SYSKEYDOWN) if system else (WM_KEYUP if up else WM_KEYDOWN)

        self._post(message, stroke.vk, _lparam(stroke, up=up))

    def _post_char(self, unit: int) -> None:
        self._post(WM_CHAR, unit, 1)

    def _post(self, message: int, wparam: int, lparam: int) -> None:
        try:
            win32api.PostMessage(self.hwnd, message, wparam, lparam)
        except pywintypes.error as error:
            raise RuntimeError(f"无法向窗口 {self.hwnd} 投递消息：{error.strerror or error}") from error


def _lparam(stroke: KeyStroke, *, up: bool) -> int:
    """按 Win32 的键消息格式打包 lParam。"""
    scan = win32api.MapVirtualKey(stroke.vk, 0)
    value = 1 | ((scan & 0xFF) << 16)

    if stroke.extended:
        value |= 1 << 24
    if up:
        # 之前的按键状态 + 状态转换位
        value |= 0xC000_0000

    return value
