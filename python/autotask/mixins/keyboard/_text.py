"""文本输入的公共工具。"""

import ctypes

import pydirectinput


def utf16_units(char: str) -> list[int]:
    """把单个字符拆成 UTF-16 码元（emoji 这类增补字符会拆成两个）。"""
    data = char.encode("utf-16-le")

    return [int.from_bytes(data[index : index + 2], "little") for index in range(0, len(data), 2)]


def send_unicode(units: list[int]) -> None:
    """用 SendInput 注入 Unicode 字符，驱动键盘打不出中文、emoji 时兜底。"""
    for unit in units:
        extra = ctypes.c_ulong(0)
        info = pydirectinput.Input_I()
        info.ki = pydirectinput.KeyBdInput(0, unit, pydirectinput.KEYEVENTF_UNICODE, 0, ctypes.pointer(extra))
        event = pydirectinput.Input(ctypes.c_ulong(1), info)

        pydirectinput.SendInput(1, ctypes.pointer(event), ctypes.sizeof(event))
