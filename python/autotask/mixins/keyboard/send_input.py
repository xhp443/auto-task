"""前台按键：把目标窗口切到前台，再用 pydirectinput 发送真实的按键事件。

注意：
- 每次发送前都会把目标窗口切到前台，会抢走用户的焦点。
- `pydirectinput` 没有 F13–F24 与小键盘数字，这些键只能走 `PostMessage`。
- 修饰键状态交给真实键盘，`GetAsyncKeyState` 也能读到，所以兼容游戏与 DirectInput。
- 布局里打不出来的字符（中文、emoji）用 Unicode 注入，普通窗口能收到，游戏不一定。
- 字母走真实按键，目标程序开着输入法时会先被输入法接管（和手动敲键一样）。
"""

from typing import override

import pydirectinput
import win32api

from ...utils.window import activate
from ._keys import KEYS, KeyStroke, parse_combo
from ._text import send_unicode, utf16_units
from .backend import BaseKeyboard

VK_RETURN = 0x0D

# 我们的键名与 pydirectinput 键名不一致的
_ALIASES = {"rwin": "winright"}


class SendInputKeyboard(BaseKeyboard):
    """绑定到一个窗口的按键发送器。"""

    @override
    def send_key(self, combo: str) -> None:
        """敲击一个按键或组合键。"""
        strokes = parse_combo(combo)
        activate(self.hwnd)

        for stroke in strokes:
            _key_down(_name(stroke))

        for stroke in reversed(strokes):
            _key_up(_name(stroke))

    @override
    def key_down(self, combo: str) -> None:
        """按住按键不松开，组合键会依次按下所有键。"""
        activate(self.hwnd)

        for stroke in parse_combo(combo):
            _key_down(_name(stroke))

    @override
    def key_up(self, combo: str) -> None:
        """松开由 `key_down` 按住的按键，组合键按逆序松开。"""
        activate(self.hwnd)

        for stroke in reversed(parse_combo(combo)):
            _key_up(_name(stroke))

    @override
    def type_text(self, text: str) -> None:
        activate(self.hwnd)

        for char in text:
            if char in "\r\n":
                _tap(_name(KeyStroke(VK_RETURN)))
                continue

            keys = _keystroke(char)
            name = None if keys is None else KEY_NAMES.get(keys[0])

            # 布局里打不出来，或者 pydirectinput 没有这个键：退回 Unicode 注入
            if keys is None or name is None:
                send_unicode(utf16_units(char))
                continue

            _, shift, ctrl, alt = keys

            _tap(name, alt=alt, ctrl=ctrl, shift=shift)


def _key_names() -> dict[int, str]:
    """虚拟键码 → pydirectinput 的键名，它发送不了的键不在表里。"""
    names: dict[int, str] = {}

    for name, stroke in KEYS.items():
        candidate = _ALIASES.get(name, name)

        if stroke.vk not in names and candidate in pydirectinput.KEYBOARD_MAPPING:
            names[stroke.vk] = candidate

    return names


KEY_NAMES = _key_names()


def _name(stroke: KeyStroke) -> str:
    name = KEY_NAMES.get(stroke.vk)

    if name is None:
        raise ValueError(f"前台注入不支持这个按键（虚拟键码 {stroke.vk:#04x}），可以改用 PostMessage 或换其他按键")

    return name


def _keystroke(char: str) -> tuple[int, bool, bool, bool] | None:
    """按当前键盘布局算出打出这个字符要按的键，以及是否要配合 shift / ctrl / alt。

    Returns:
        `(虚拟键码, shift, ctrl, alt)`；布局里打不出来（中文、emoji）时返回 `None`。
    """
    result = win32api.VkKeyScan(char)

    if result < 0:
        return None

    state = (result >> 8) & 0xFF

    # 高位按位表示 shift / ctrl / alt，AltGr 会同时置 ctrl 与 alt
    return result & 0xFF, bool(state & 0x01), bool(state & 0x02), bool(state & 0x04)


def _tap(name: str, *, alt: bool = False, ctrl: bool = False, shift: bool = False) -> None:
    """按下并松开一个键，需要时带着修饰键一起按。"""
    modifiers = [modifier for modifier, pressed in (("ctrl", ctrl), ("alt", alt), ("shift", shift)) if pressed]

    for modifier in modifiers:
        _key_down(modifier)

    _key_down(name)
    _key_up(name)

    for modifier in reversed(modifiers):
        _key_up(modifier)


def _key_down(name: str) -> None:
    pydirectinput.keyDown(name, _pause=False)


def _key_up(name: str) -> None:
    pydirectinput.keyUp(name, _pause=False)
