"""颜色识别能力。"""

import time

from ...utils.detect import Color
from ...utils.window import WindowInfo
from .base import Box, Feature, Region, VisionBase


class ColorMixin(VisionBase):
    """颜色识别相关方法。"""

    def find_color(
        self,
        color: Color,
        *,
        threshold: float = 1,
        min_area: int = 1,
        region: Region | None = None,
        window: WindowInfo | int | None = None,
    ) -> list[Box]:
        """查找画面中符合颜色的所有色块，按面积从大到小返回。

        Args:
            color: 目标颜色，传入 `(r, g, b)` 三元组。
            threshold: 颜色的相似度阈值 0~1，1 表示每个通道完全相同。
            min_area: 连通区域的最小像素数，小于该值的色块会被忽略。
            region: 只识别这块比例区域 `(x, y, width, height)`，取值 0~1；不传时识别整个目标窗口。
            window: 目标窗口，不传时用脚本的默认窗口。
        """
        return self._find_all(
            Feature(color=color, min_area=min_area),
            threshold=threshold,
            region=region,
            window=window,
        )

    def wait_color(
        self,
        color: Color,
        *,
        threshold: float = 1,
        min_area: int = 1,
        region: Region | None = None,
        time_out: float = 10,
        window: WindowInfo | int | None = None,
    ) -> Box | None:
        """轮询画面直到出现符合颜色的色块，超时返回 None；`time_out` 为 0 时无限等待。"""
        return self._wait(
            Feature(color=color, min_area=min_area),
            threshold=threshold,
            region=region,
            time_out=time_out,
            window=window,
        )

    def wait_click_color(
        self,
        color: Color,
        *,
        threshold: float = 1,
        min_area: int = 1,
        region: Region | None = None,
        time_out: float = 10,
        window: WindowInfo | int | None = None,
        after_sleep: float = 0.1,
    ) -> Box | None:
        """等待符合颜色的色块出现并点击它，超时返回 None；`time_out` 为 0 时无限等待。"""
        box = self.wait_color(
            color,
            threshold=threshold,
            min_area=min_area,
            region=region,
            time_out=time_out,
            window=window,
        )

        if box is None:
            return None

        self._click_box(box, window)

        if after_sleep > 0:
            time.sleep(after_sleep)

        return box
