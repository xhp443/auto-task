"""键盘操作能力。"""

import time

from ...utils.config import current
from ..base import ScriptSupport
from ..window import WindowInfo
from .backend import BaseKeyboard
from .lghub import LghubKeyboard
from .post_message import PostMessageKeyboard
from .send_input import SendInputKeyboard

_senders: dict[tuple[str, int], BaseKeyboard] = {}


class KeyboardMixin(ScriptSupport):
    """键盘相关方法。"""

    def input_text(
        self,
        text: str,
        *,
        window: int | WindowInfo | None = None,
        after_sleep: float = 0.1,
    ) -> None:
        """向目标窗口输入一段文本，支持中文与 emoji。"""
        _keyboard(self._target(window)).type_text(text)

        if after_sleep > 0:
            time.sleep(after_sleep)

    def send_key(
        self,
        key: str,
        *,
        window: int | WindowInfo | None = None,
        after_sleep: float = 0.1,
    ) -> None:
        """按下并松开一个按键或组合键，如 `enter`、`ctrl+a`。"""
        _keyboard(self._target(window)).send_key(key)

        if after_sleep > 0:
            time.sleep(after_sleep)

    def key_down(
        self,
        key: str,
        *,
        window: int | WindowInfo | None = None,
        after_sleep: float = 0.1,
    ) -> None:
        """按住按键不松开，组合键会依次按下所有键，需配合 `key_up`。"""
        _keyboard(self._target(window)).key_down(key)

        if after_sleep > 0:
            time.sleep(after_sleep)

    def key_up(
        self,
        key: str,
        *,
        window: int | WindowInfo | None = None,
        after_sleep: float = 0.1,
    ) -> None:
        """松开由 `key_down` 按住的按键，组合键按逆序松开。"""
        _keyboard(self._target(window)).key_up(key)

        if after_sleep > 0:
            time.sleep(after_sleep)


def _keyboard(hwnd: int) -> BaseKeyboard:
    """按全局设置选择发送方式，同一个窗口复用同一个发送器。"""
    method = current().input_method

    # `key_down` 按住的修饰键要跨调用保持，所以按（方式，窗口）缓存
    key = (method, hwnd)

    sender = _senders.get(key)
    if sender is not None:
        return sender

    match method:
        case "post_message":
            created: BaseKeyboard = PostMessageKeyboard(hwnd)
        case "send_input":
            created = SendInputKeyboard(hwnd)
        case "lghub":
            created = LghubKeyboard(hwnd)
        case _:
            raise NotImplementedError(f"交互方式 {method} 尚未实现")

    _senders[key] = created

    return created
