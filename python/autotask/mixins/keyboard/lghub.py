"""驱动按键：通过罗技 G HUB 虚拟总线发出 HID 键盘报告。

注意：
- 需要本机安装并运行 Logitech G HUB；每次操作前都会把目标窗口切到前台，会抢走用户的焦点。
- HID 键盘只能发 ASCII，中文与 emoji 会退回 SendInput 的 Unicode 注入。
- 事件与真实硬件一致（不带 `LLKHF_INJECTED`），游戏与 Raw Input 程序也能收到。
"""

import time
from typing import override

from ...utils.window import activate
from .._lghub import USAGE_LEFT_SHIFT, device
from ._hid import ascii_usage, usage_of
from ._keys import parse_combo
from ._text import send_unicode, utf16_units
from .backend import BaseKeyboard

# 按下与抬起之间的保持时间，太短部分程序收不到
KEY_HOLD = 0.02
# 连续打字时每个字符之间的间隔
TYPE_INTERVAL = 0.012

USAGE_ENTER = 0x28
USAGE_TAB = 0x2B


class LghubKeyboard(BaseKeyboard):
    """绑定到一个窗口的驱动级按键发送器。"""

    @override
    def send_key(self, combo: str) -> None:
        usages = [usage_of(stroke) for stroke in parse_combo(combo)]

        activate(self.hwnd)
        target = device()

        for usage in usages:
            target.key_down(usage)

        time.sleep(KEY_HOLD)

        for usage in reversed(usages):
            target.key_up(usage)

    @override
    def key_down(self, combo: str) -> None:
        usages = [usage_of(stroke) for stroke in parse_combo(combo)]

        activate(self.hwnd)
        target = device()

        for usage in usages:
            target.key_down(usage)

    @override
    def key_up(self, combo: str) -> None:
        usages = [usage_of(stroke) for stroke in reversed(parse_combo(combo))]

        activate(self.hwnd)
        target = device()

        for usage in usages:
            target.key_up(usage)

    @override
    def type_text(self, text: str) -> None:
        activate(self.hwnd)
        target = device()

        for char in text:
            if char in "\r\n":
                target.tap(USAGE_ENTER, KEY_HOLD)
                time.sleep(TYPE_INTERVAL)
                continue

            if char == "\t":
                target.tap(USAGE_TAB, KEY_HOLD)
                time.sleep(TYPE_INTERVAL)
                continue

            mapped = ascii_usage(char)

            if mapped is None:
                # 其余 ASCII 控制字符直接忽略
                if ord(char) < 0x80:
                    continue

                # HID 键盘没有中文/emoji 的 usage，只能退回 Unicode 注入
                send_unicode(utf16_units(char))
                continue

            usage, shift = mapped

            if shift:
                target.key_down(USAGE_LEFT_SHIFT)

            target.tap(usage, KEY_HOLD)

            if shift:
                target.key_up(USAGE_LEFT_SHIFT)

            time.sleep(TYPE_INTERVAL)
