"""Win32 虚拟键码 → USB HID usage 映射与 ASCII 打字表。"""

from ._keys import KeyStroke

# 常用键的 HID usage（USB HID Usage Tables，Keyboard/Keypad page 0x07）
_USAGE_BY_VK: dict[int, int] = {
    0x08: 0x2A,  # Backspace
    0x09: 0x2B,  # Tab
    0x0D: 0x28,  # Enter
    0x10: 0xE1,  # Shift
    0x11: 0xE0,  # Ctrl
    0x12: 0xE2,  # Alt
    0x13: 0x48,  # Pause
    0x14: 0x39,  # CapsLock
    0x1B: 0x29,  # Esc
    0x20: 0x2C,  # Space
    0x21: 0x4B,  # PageUp
    0x22: 0x4E,  # PageDown
    0x23: 0x4D,  # End
    0x24: 0x4A,  # Home
    0x25: 0x50,  # Left
    0x26: 0x52,  # Up
    0x27: 0x4F,  # Right
    0x28: 0x51,  # Down
    0x2C: 0x46,  # PrintScreen
    0x2D: 0x49,  # Insert
    0x2E: 0x4C,  # Delete
    0x5B: 0xE3,  # Win
    0x5C: 0xE7,  # RWin
    0x5D: 0x65,  # Apps
    0x90: 0x53,  # NumLock
    0x91: 0x47,  # ScrollLock
    0xBA: 0x33,  # ;
    0xBB: 0x2E,  # =
    0xBC: 0x36,  # ,
    0xBD: 0x2D,  # -
    0xBE: 0x37,  # .
    0xBF: 0x38,  # /
    0xC0: 0x35,  # `
    0xDB: 0x2F,  # [
    0xDC: 0x31,  # \
    0xDD: 0x30,  # ]
    0xDE: 0x34,  # '
    # 小键盘
    0x60: 0x62,
    0x61: 0x59,
    0x62: 0x5A,
    0x63: 0x5B,
    0x64: 0x5C,
    0x65: 0x5D,
    0x66: 0x5E,
    0x67: 0x5F,
    0x68: 0x60,
    0x69: 0x61,
    0x6A: 0x55,
    0x6B: 0x57,
    0x6D: 0x56,
    0x6E: 0x63,
    0x6F: 0x54,
}

# 字符 → (HID usage, 是否需要 Shift)
_ASCII: dict[str, tuple[int, bool]] = {
    " ": (0x2C, False),
    "\t": (0x2B, False),
    "\n": (0x28, False),
    "-": (0x2D, False),
    "=": (0x2E, False),
    "[": (0x2F, False),
    "]": (0x30, False),
    "\\": (0x31, False),
    ";": (0x33, False),
    "'": (0x34, False),
    "`": (0x35, False),
    ",": (0x36, False),
    ".": (0x37, False),
    "/": (0x38, False),
    "!": (0x1E, True),
    "@": (0x1F, True),
    "#": (0x20, True),
    "$": (0x21, True),
    "%": (0x22, True),
    "^": (0x23, True),
    "&": (0x24, True),
    "*": (0x25, True),
    "(": (0x26, True),
    ")": (0x27, True),
    "_": (0x2D, True),
    "+": (0x2E, True),
    "{": (0x2F, True),
    "}": (0x30, True),
    "|": (0x31, True),
    ":": (0x33, True),
    '"': (0x34, True),
    "<": (0x36, True),
    ">": (0x37, True),
    "?": (0x38, True),
    "~": (0x35, True),
}


def usage_of(stroke: KeyStroke) -> int:
    """按键 → HID usage；驱动不支持的键抛 `ValueError`。"""
    vk = stroke.vk

    if 0x41 <= vk <= 0x5A:
        return 0x04 + vk - 0x41

    if 0x30 <= vk <= 0x39:
        return 0x27 if vk == 0x30 else 0x1E + vk - 0x31

    if 0x70 <= vk <= 0x87:
        offset = vk - 0x70

        return 0x3A + offset if offset < 12 else 0x68 + offset - 12

    usage = _USAGE_BY_VK.get(vk)

    if usage is None:
        raise ValueError(f"驱动键盘不支持这个按键（虚拟键码 {vk:#04x}）")

    return usage


def ascii_usage(char: str) -> tuple[int, bool] | None:
    """字符 → (HID usage, 是否需要 Shift)；不是 ASCII 可打印字符时返回 `None`。"""
    if "a" <= char <= "z":
        return 0x04 + ord(char) - ord("a"), False

    if "A" <= char <= "Z":
        return 0x04 + ord(char) - ord("A"), True

    if "1" <= char <= "9":
        return 0x1E + ord(char) - ord("1"), False

    if char == "0":
        return 0x27, False

    return _ASCII.get(char)
