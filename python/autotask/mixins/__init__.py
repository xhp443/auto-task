"""按分类拆分的脚本能力。"""

from .capture import CaptureMixin
from .flow import FlowMixin
from .keyboard import KeyboardMixin
from .mouse import MouseMixin
from .overlay import OverlayMixin
from .vision import VisionMixin
from .window import WindowMixin

__all__ = [
    "CaptureMixin",
    "FlowMixin",
    "KeyboardMixin",
    "MouseMixin",
    "OverlayMixin",
    "VisionMixin",
    "WindowMixin",
]
