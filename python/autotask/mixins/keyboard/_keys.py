"""按键与组合键的解析。"""

import ctypes
from dataclasses import dataclass

# 修饰键的按下顺序固定，避免 `ctrl+shift` 与 `shift+ctrl` 行为不一致
MODIFIERS = frozenset({"alt", "ctrl", "shift", "win"})
MODIFIER_ORDER = ("ctrl", "alt", "shift", "win")
_KEY_DOWN = 0x8000

_user32 = ctypes.WinDLL("user32", use_last_error=True)
_user32.GetAsyncKeyState.argtypes = [ctypes.c_int]
_user32.GetAsyncKeyState.restype = ctypes.c_short


@dataclass(frozen=True)
class KeyStroke:
    """一个按键。

    Attributes:
        vk: Win32 虚拟键码。
        extended: 是否为扩展键（方向键、Del、小键盘除号等需要带扩展标志）。
    """

    vk: int
    extended: bool = False


def parse_combo(combo: str) -> list[KeyStroke]:
    """解析按键或组合键，修饰键排在主键前面。

    Args:
        combo: 形如 `"ctrl+a"`、`"enter"`、`"ctrl+alt+delete"` 的写法；
            加号键本身可以写成 `"+"` 或 `"plus"`，也可以用 `"ctrl++"` 表示按住 `ctrl` 再按 `+`。
            只写修饰键（如 `"shift"`）时返回修饰键本身，用于单独按住/松开。

    Returns:
        依次按下的按键；有主键时最后一个一定是主键。

    Raises:
        ValueError: 有无法识别的键名，或组合键里出现多个主键。
    """
    modifiers: list[str] = []
    keys: list[str] = []

    for name in _split(combo):
        if name in MODIFIERS:
            if name not in modifiers:
                modifiers.append(name)
            continue

        keys.append(name)

    if len(keys) > 1:
        raise ValueError(f"组合键只能包含一个主键：{combo!r}")

    ordered = [*[name for name in MODIFIER_ORDER if name in modifiers], *keys]

    return [lookup(name) for name in ordered]


def lookup(name: str) -> KeyStroke:
    """按名称取按键，支持别名。

    Raises:
        ValueError: 键名无法识别。
    """
    stroke = KEYS.get(name.strip().casefold())

    if stroke is None:
        raise ValueError(f"未知的按键：{name!r}")

    return stroke


def combo_pressed(combo: str) -> bool:
    """检查按键或组合键当前是否已按下。"""
    return all(bool(_user32.GetAsyncKeyState(stroke.vk) & _KEY_DOWN) for stroke in parse_combo(combo))


def _split(combo: str) -> list[str]:
    text = combo.strip()

    if not text:
        raise ValueError("按键不能为空")

    if text == "+":
        return ["plus"]

    names = [name.strip().casefold() for name in text.split("+") if name.strip()]

    # `ctrl++` / `ctrl+a+`：末尾的 `+` 是要按的加号键
    if text.endswith("+"):
        names.append("plus")

    if not names:
        raise ValueError("按键不能为空")

    return names


def _keys() -> dict[str, KeyStroke]:
    """键名到按键的映射。

    以 Win32 虚拟键码（`VK_*`）为准，别名尽量贴近脚本里常见的写法。
    """
    keys: dict[str, KeyStroke] = {}

    def add(stroke: KeyStroke, *names: str) -> None:
        for name in names:
            keys[name] = stroke

    # 字母与数字
    for code in range(ord("A"), ord("Z") + 1):
        add(KeyStroke(code), chr(code).lower())
    for digit in range(10):
        add(KeyStroke(0x30 + digit), str(digit))

    # 功能键
    for index in range(1, 25):
        add(KeyStroke(0x6F + index), f"f{index}")

    # 控制键
    add(KeyStroke(0x08), "backspace", "back")
    add(KeyStroke(0x09), "tab")
    add(KeyStroke(0x0D), "enter", "return")
    add(KeyStroke(0x10), "shift")
    add(KeyStroke(0x11), "ctrl", "control")
    add(KeyStroke(0x12), "alt")
    add(KeyStroke(0x13), "pause", "break")
    add(KeyStroke(0x14), "capslock", "caps")
    add(KeyStroke(0x1B), "esc", "escape")
    add(KeyStroke(0x20), "space")
    add(KeyStroke(0x5B, extended=True), "win", "lwin", "super", "meta")
    add(KeyStroke(0x5C, extended=True), "rwin")
    add(KeyStroke(0x5D, extended=True), "apps", "contextmenu")

    # 编辑与导航
    add(KeyStroke(0x21, extended=True), "pageup", "pgup")
    add(KeyStroke(0x22, extended=True), "pagedown", "pgdn")
    add(KeyStroke(0x23, extended=True), "end")
    add(KeyStroke(0x24, extended=True), "home")
    add(KeyStroke(0x25, extended=True), "left", "arrowleft")
    add(KeyStroke(0x26, extended=True), "up", "arrowup")
    add(KeyStroke(0x27, extended=True), "right", "arrowright")
    add(KeyStroke(0x28, extended=True), "down", "arrowdown")
    add(KeyStroke(0x2D, extended=True), "insert", "ins")
    add(KeyStroke(0x2E, extended=True), "delete", "del")
    add(KeyStroke(0x2C, extended=True), "printscreen", "prtsc")

    # 锁定键
    add(KeyStroke(0x90), "numlock")
    add(KeyStroke(0x91), "scrolllock")

    # 小键盘
    for digit in range(10):
        add(KeyStroke(0x60 + digit), f"num{digit}")
    add(KeyStroke(0x6A), "multiply")
    add(KeyStroke(0x6B), "add")
    add(KeyStroke(0x6D), "subtract")
    add(KeyStroke(0x6E), "decimal")
    add(KeyStroke(0x6F, extended=True), "divide")

    # 符号键（美式布局的 OEM 键）
    add(KeyStroke(0xBA), ";", "semicolon")
    add(KeyStroke(0xBB), "=", "equal", "equals", "plus")
    add(KeyStroke(0xBC), ",", "comma")
    add(KeyStroke(0xBD), "-", "minus")
    add(KeyStroke(0xBE), ".", "period", "dot")
    add(KeyStroke(0xBF), "/", "slash")
    add(KeyStroke(0xC0), "`", "backquote", "grave")
    add(KeyStroke(0xDB), "[", "bracketleft")
    add(KeyStroke(0xDC), "\\", "backslash")
    add(KeyStroke(0xDD), "]", "bracketright")
    add(KeyStroke(0xDE), "'", "quote", "apostrophe")

    return keys


KEYS = _keys()
