"""图片匹配能力。"""

import time
from collections.abc import Sequence
from pathlib import Path

from ...utils.detect import Template
from ...utils.window import WindowInfo
from .base import Box, Feature, Region, VisionBase, load_feature_path, resolve_feature


class ImageMixin(VisionBase):
    """图片匹配相关方法。"""

    def load_images(self, paths: str | Path | Sequence[str | Path]) -> list[Template]:
        """提前加载并预处理模板图片，支持图片文件、图片目录或路径列表。"""
        items: Sequence[str | Path] = [paths] if isinstance(paths, (str, Path)) else paths

        if not items:
            raise ValueError("至少需要一张模板图片")

        templates: list[Template] = []

        for item in items:
            resolved = resolve_feature(str(item))
            loaded = load_feature_path(resolved)

            if loaded.model is not None:
                raise ValueError(f"图片匹配需要模板图片，不是 ONNX 模型：{resolved}")

            templates.extend(loaded.templates)

        return templates

    def find_image(
        self,
        images: Template | Sequence[Template],
        *,
        threshold: float = 0.8,
        region: Region | None = None,
        window: WindowInfo | int | None = None,
    ) -> list[Box]:
        """用模板图片查找所有匹配项，按相似度降序返回。"""
        return self._find_all(
            _image_feature(images),
            threshold=threshold,
            region=region,
            window=window,
        )

    def wait_image(
        self,
        images: Template | Sequence[Template],
        *,
        threshold: float = 0.8,
        region: Region | None = None,
        time_out: float = 10,
        window: WindowInfo | int | None = None,
    ) -> Box | None:
        """轮询画面直到任一模板图片出现，超时返回 None；`time_out` 为 0 时无限等待。"""
        return self._wait(
            _image_feature(images),
            threshold=threshold,
            region=region,
            time_out=time_out,
            window=window,
        )

    def wait_click_image(
        self,
        images: Template | Sequence[Template],
        *,
        threshold: float = 0.8,
        region: Region | None = None,
        time_out: float = 10,
        window: WindowInfo | int | None = None,
        after_sleep: float = 0.1,
    ) -> Box | None:
        """等待模板图片出现并点击它，超时返回 None；`time_out` 为 0 时无限等待。"""
        box = self.wait_image(
            images,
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


def _image_feature(images: Template | Sequence[Template]) -> Feature:
    if isinstance(images, Template):
        return Feature(templates=(images,))

    if not isinstance(images, Sequence) or not images:
        raise ValueError("图片匹配需要传入 load_images 返回的模板图片")

    templates = tuple(images)

    if any(not isinstance(item, Template) for item in templates):
        raise TypeError("图片匹配只能传入 load_images 返回的模板图片")

    return Feature(templates=templates)
