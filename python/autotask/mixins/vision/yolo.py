"""YOLO 识别能力。"""

import time
from pathlib import Path

from ...utils.detect import OnnxModel
from ...utils.window import WindowInfo
from .base import Box, Feature, Region, VisionBase, load_feature_path, resolve_feature


class YoloMixin(VisionBase):
    """YOLO 识别相关方法。"""

    def load_model(self, path: str | Path) -> OnnxModel:
        """加载 YOLO 的 ONNX 模型，供识别方法传入使用。"""
        resolved = resolve_feature(str(path))

        if resolved.suffix.lower() != ".onnx":
            raise ValueError(f"YOLO 模型必须是 .onnx 文件：{resolved}")

        loaded = load_feature_path(resolved)

        if loaded.model is None:
            raise ValueError(f"无法加载 YOLO 模型：{resolved}")

        return loaded.model

    def find_yolo(
        self,
        model: OnnxModel,
        *,
        target: str | None = None,
        threshold: float = 0.25,
        region: Region | None = None,
        window: WindowInfo | int | None = None,
    ) -> list[Box]:
        """用 YOLO 模型查找指定类别的所有目标，按置信度降序返回。"""
        return self._find_all(
            _yolo_feature(model),
            target=target,
            threshold=threshold,
            region=region,
            window=window,
        )

    def wait_yolo(
        self,
        model: OnnxModel,
        *,
        target: str | None = None,
        threshold: float = 0.25,
        region: Region | None = None,
        time_out: float = 10,
        window: WindowInfo | int | None = None,
    ) -> Box | None:
        """轮询画面直到 YOLO 找到指定类别的目标，超时返回 None；`time_out` 为 0 时无限等待。"""
        return self._wait(
            _yolo_feature(model),
            target=target,
            threshold=threshold,
            region=region,
            time_out=time_out,
            window=window,
        )

    def wait_click_yolo(
        self,
        model: OnnxModel,
        *,
        target: str | None = None,
        threshold: float = 0.25,
        region: Region | None = None,
        time_out: float = 10,
        window: WindowInfo | int | None = None,
        after_sleep: float = 0.1,
    ) -> Box | None:
        """等待 YOLO 找到指定类别的目标并点击它，超时返回 None；`time_out` 为 0 时无限等待。"""
        box = self.wait_yolo(
            model,
            target=target,
            threshold=threshold,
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


def _yolo_feature(model: OnnxModel) -> Feature:
    if not isinstance(model, OnnxModel):
        raise TypeError("YOLO 识别需要传入 load_model 返回的模型，例如 self.model")

    return Feature(model=model)
