"""Auto Task 脚本运行时。"""

from .base import BaseScript
from .mixins.capture import Frame
from .mixins.vision import Box, Color, Region, Text
from .utils.config import Settings
from .utils.detect import Template
from .utils.dpi import enable as enable_dpi
from .utils.window import WindowInfo, WindowQuery

# 坐标按物理像素处理，否则系统缩放会让鼠标落到「坐标 × 缩放比例」的位置
enable_dpi()

__all__ = [
    "BaseScript",
    "Box",
    "Color",
    "Frame",
    "Region",
    "Settings",
    "Template",
    "Text",
    "WindowInfo",
    "WindowQuery",
]
