"""一张抓到的画面。

视觉识别需要的是「画面 + 它在屏幕上的位置」，所以截图结果不是裸的 numpy 数组，
而是带上原点、来源与 HDR 标记，识别出比例坐标后可以直接换算成屏幕坐标去点击。
"""

from __future__ import annotations

import math
from dataclasses import dataclass, replace
from pathlib import Path

import numpy as np
from PIL import Image

from ...utils.config import CaptureMethod


@dataclass(frozen=True, slots=True)
class Frame:
    """一张截图。

    Attributes:
        image: `H×W×3` 的 uint8 RGB 数组，可直接喂给 onnxruntime 等推理入口。
        origin: 画面左上角在屏幕上的物理像素坐标，多显示器时可能为负。
        source: 产生这张画面的截图方式。
        hdr: 画面是否来自 HDR 源；为 `True` 时已经做过 tone mapping 转成 8 位。
        hwnd: 窗口截图的窗口句柄；整屏（DXGI）截图时为 `None`。
    """

    image: np.ndarray
    origin: tuple[int, int] = (0, 0)
    source: CaptureMethod = "wgc"
    hdr: bool = False
    hwnd: int | None = None

    def __post_init__(self) -> None:
        if self.image.ndim != 3 or self.image.shape[2] != 3:
            raise ValueError(f"画面必须是 H×W×3 的 RGB 数组，实际是 {self.image.shape}")

        if self.image.dtype != np.uint8:
            raise ValueError(f"画面必须是 uint8，实际是 {self.image.dtype}")

    @property
    def width(self) -> int:
        return int(self.image.shape[1])

    @property
    def height(self) -> int:
        return int(self.image.shape[0])

    @property
    def size(self) -> tuple[int, int]:
        return self.width, self.height

    def to_pil(self) -> Image.Image:
        """转成 PIL 图像，保存或预览用。"""
        return Image.fromarray(self.image, "RGB")

    def to_bgr(self) -> np.ndarray:
        """转成 OpenCV 习惯的 BGR 顺序。"""
        return np.ascontiguousarray(self.image[:, :, ::-1])

    def to_screen(self, x: float, y: float) -> tuple[int, int]:
        """把画面内的比例坐标（0~1）换成屏幕物理坐标。"""
        return round(self.origin[0] + x * self.width), round(self.origin[1] + y * self.height)

    def cut(self, x: float, y: float, to_x: float, to_y: float) -> Frame:
        """按比例裁剪一块，参数与 `VisionMixin.ocr` 一致（0~1，右下开区间）。"""
        left = min(max(round(x * self.width), 0), self.width - 1)
        top = min(max(round(y * self.height), 0), self.height - 1)
        right = min(max(round(to_x * self.width), left + 1), self.width)
        bottom = min(max(round(to_y * self.height), top + 1), self.height)

        return replace(
            self,
            image=self.image[top:bottom, left:right],
            origin=(self.origin[0] + left, self.origin[1] + top),
        )

    def cut_region(self, x: float, y: float, width: float, height: float) -> Frame:
        """按画面比例裁剪一块，`x`、`y`、`width`、`height` 取值 0~1。"""
        if not all(math.isfinite(value) for value in (x, y, width, height)):
            raise ValueError(f"裁剪区域必须是有限数值：{x}, {y}, {width}, {height}")
        if x < 0 or y < 0 or width <= 0 or height <= 0:
            raise ValueError(f"裁剪区域无效：{x}, {y} {width}×{height}")
        if x + width > 1 + 1e-9 or y + height > 1 + 1e-9:
            raise ValueError(f"裁剪区域超出画面范围：{x}, {y} {width}×{height}")

        return self.cut(x, y, x + width, y + height)

    def cut_pixels(self, x: int, y: int, width: int, height: int) -> Frame:
        """按屏幕物理坐标裁剪一块，超出画面的部分自动截掉。"""
        left = max(x, self.origin[0])
        top = max(y, self.origin[1])
        right = min(x + width, self.origin[0] + self.width)
        bottom = min(y + height, self.origin[1] + self.height)

        if right <= left or bottom <= top:
            raise ValueError(f"裁剪区域 {x},{y} {width}×{height} 与画面没有交集")

        offset_x = left - self.origin[0]
        offset_y = top - self.origin[1]

        return replace(
            self,
            image=self.image[offset_y : offset_y + bottom - top, offset_x : offset_x + right - left],
            origin=(left, top),
        )

    def save(self, path: str | Path) -> Path:
        """把画面存成图片，返回写入的路径。"""
        target = Path(path)

        if target.parent and not target.parent.exists():
            target.parent.mkdir(parents=True, exist_ok=True)

        self.to_pil().save(target)

        return target
