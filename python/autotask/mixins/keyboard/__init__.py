"""键盘操作能力。"""

from ._keys import combo_pressed
from .base import KeyboardMixin

__all__ = [
    "KeyboardMixin",
    "combo_pressed",
]
