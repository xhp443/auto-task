"""图像识别能力。"""

from ...utils.detect import Color
from .base import Box, Region, Text
from .color import ColorMixin
from .image import ImageMixin
from .ocr import OcrMixin
from .yolo import YoloMixin


class VisionMixin(YoloMixin, ImageMixin, OcrMixin, ColorMixin):
    """图像识别相关方法。"""


__all__ = [
    "Box",
    "Color",
    "Region",
    "Text",
    "VisionMixin",
]
