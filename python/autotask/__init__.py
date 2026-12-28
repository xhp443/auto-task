"""Auto Task 脚本运行时。"""

from .base import BaseScript
from .fields import Field
from .utils.dpi import enable as enable_dpi
from .utils.window import WindowQuery

# 坐标按物理像素处理，否则系统缩放会让鼠标落到「坐标 × 缩放比例」的位置
enable_dpi()

__all__ = [
    "BaseScript",
    "Field",
    "WindowQuery",
]
