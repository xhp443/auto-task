"""文字识别能力。"""

import time

from ...utils.detect import load_ocr_engine, recognize_text
from ...utils.window import WindowInfo
from .base import POLL_INTERVAL, Region, Text, VisionBase, match_to_box


class OcrMixin(VisionBase):
    """文字识别相关方法。"""

    def ocr(
        self,
        match: str | None = None,
        *,
        threshold: float = 0.8,
        region: Region | None = None,
        window: WindowInfo | int | None = None,
    ) -> list[Text]:
        """识别目标窗口内的文字，返回文字及对应坐标。

        Args:
            match: 非空时按正则表达式筛选（忽略大小写，`re.search` 语义），例如 `确定|取消`。
            region: 只识别这块比例区域 `(x, y, width, height)`，取值 0~1；不传时识别整个目标窗口。
            threshold: 文字置信度阈值。
            window: 目标窗口，不传时用脚本的默认窗口。
        """
        return [
            text
            for _, text in self._recognize(
                match,
                threshold=threshold,
                region=region,
                window=window,
            )
        ]

    def wait_text(
        self,
        match: str | None = None,
        *,
        threshold: float = 0.8,
        region: Region | None = None,
        time_out: float = 10,
        window: WindowInfo | int | None = None,
    ) -> Text | None:
        """轮询画面直到出现正则匹配的文字，返回置信度最高的结果，超时返回 None；`time_out` 为 0 时无限等待。"""
        deadline = None if time_out <= 0 else time.monotonic() + time_out

        while True:
            results = self._recognize(
                match,
                threshold=threshold,
                region=region,
                window=window,
            )

            if results:
                return max(results, key=lambda item: item[0])[1]

            if deadline is None:
                time.sleep(POLL_INTERVAL)
                continue

            remaining = deadline - time.monotonic()

            if remaining <= 0:
                return None

            time.sleep(min(POLL_INTERVAL, remaining))

    def wait_click_text(
        self,
        match: str | None = None,
        *,
        threshold: float = 0.8,
        region: Region | None = None,
        time_out: float = 10,
        window: WindowInfo | int | None = None,
        after_sleep: float = 0.1,
    ) -> Text | None:
        """等待正则匹配的文字出现并点击它，超时返回 None；`time_out` 为 0 时无限等待。"""
        text = self.wait_text(
            match,
            threshold=threshold,
            region=region,
            time_out=time_out,
            window=window,
        )

        if text is None:
            return None

        self._click_box(text.box, window)

        if after_sleep > 0:
            time.sleep(after_sleep)

        return text

    def _recognize(
        self,
        match: str | None,
        *,
        threshold: float,
        region: Region | None,
        window: WindowInfo | int | None,
    ) -> list[tuple[float, Text]]:
        full, frame = self._capture(region, window)
        offset_x = frame.origin[0] - full.origin[0]
        offset_y = frame.origin[1] - full.origin[1]
        matches = recognize_text(load_ocr_engine(), frame.to_bgr(), match=match, threshold=threshold)
        results: list[tuple[float, Text]] = []

        for match_item in matches:
            box = match_to_box(match_item, offset_x, offset_y, full.width, full.height)

            if box is not None:
                results.append((match_item.confidence, Text(match_item.label, box)))

        return results
