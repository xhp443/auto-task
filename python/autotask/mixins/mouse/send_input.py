"""前台鼠标：把目标窗口切到前台，再用 pydirectinput 发送真实的鼠标事件。

注意：
- 每次操作前都会把目标窗口切到前台，会抢走用户的焦点。
- `pydirectinput` 没有滚轮接口，滚轮用 `SendInput` 自己发。
"""

import ctypes
from typing import override

import pydirectinput

from ...utils.window import activate
from ._motion import position, steps
from .backend import BaseMouse, MouseButton

# 自动化场景不需要「鼠标停在左上角就中止」的保护
pydirectinput.FAILSAFE = False

MOUSEEVENTF_WHEEL = 0x0800
WHEEL_DELTA = 120


class SendInputMouse(BaseMouse):
    """绑定到一个窗口的鼠标后端。"""

    @override
    def _mouse_down(self, x: float, y: float, button: MouseButton = "left") -> None:
        activate(self.hwnd)
        pydirectinput.moveTo(round(x), round(y), _pause=False)
        pydirectinput.mouseDown(button=button, _pause=False)

    @override
    def _mouse_up(self, x: float, y: float, button: MouseButton = "left") -> None:
        activate(self.hwnd)
        pydirectinput.moveTo(round(x), round(y), _pause=False)
        pydirectinput.mouseUp(button=button, _pause=False)

    @override
    def _move_to(self, x: float, y: float, duration: float) -> None:
        activate(self.hwnd)

        for px, py in steps(position(), (x, y), duration):
            pydirectinput.moveTo(round(px), round(py), _pause=False)

    @override
    def _scroll(self, x: float, y: float, count: int) -> None:
        activate(self.hwnd)
        # fix: _pause=True 移动到指定位置等待一下，否则立刻滚动可能会失效
        pydirectinput.moveTo(round(x), round(y), _pause=True)
        _scroll(count)


def _scroll(count: int) -> None:
    """滚动滚轮，正数向下、负数向上。"""
    extra = ctypes.c_ulong(0)
    info = pydirectinput.Input_I()
    info.mi = pydirectinput.MouseInput(
        0,
        0,
        (-WHEEL_DELTA * count) & 0xFFFFFFFF,
        MOUSEEVENTF_WHEEL,
        0,
        ctypes.pointer(extra),
    )
    event = pydirectinput.Input(ctypes.c_ulong(0), info)

    pydirectinput.SendInput(1, ctypes.pointer(event), ctypes.sizeof(event))
