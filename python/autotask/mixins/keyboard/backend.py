"""按键公共接口。"""

from abc import ABC, abstractmethod


class BaseKeyboard(ABC):
    """绑定到一个窗口的按键后端。"""

    def __init__(self, hwnd: int) -> None:
        self._hwnd = hwnd

    @property
    def hwnd(self) -> int:
        """目标窗口句柄。"""
        return self._hwnd

    @abstractmethod
    def send_key(self, combo: str) -> None:
        """按下并松开一个按键或组合键。"""

    @abstractmethod
    def key_down(self, combo: str) -> None:
        """按住按键不松开，需配合 `key_up`。"""

    @abstractmethod
    def key_up(self, combo: str) -> None:
        """松开 `key_down` 按住的按键。"""

    @abstractmethod
    def type_text(self, text: str) -> None:
        """输入一段文本，支持中文与 emoji。"""
