"""图像识别公共类型与画面处理。"""

import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, cast

import numpy as np

from ...utils.detect import (
    Color,
    Match,
    OnnxModel,
    Template,
    detect_color,
    detect_onnx,
    detect_templates,
    load_onnx,
    load_templates,
)
from ...utils.geometry import Region
from ...utils.window import WindowInfo
from ..base import ScriptSupport
from ..capture.base import capture_frame
from ..capture.frame import Frame

_FEATURE_SUFFIXES = (".onnx", ".png", ".jpg", ".jpeg", ".bmp", ".webp")
_IMAGE_SUFFIXES = frozenset(_FEATURE_SUFFIXES[1:])
POLL_INTERVAL = 0.2


@dataclass(frozen=True)
class Box:
    """识别结果的包围盒，坐标是目标窗口客户区的比例（0~1）。

    Attributes:
        x: 包围盒左上角相对窗口客户区宽度的比例。
        y: 包围盒左上角相对窗口客户区高度的比例。
        width: 包围盒宽度相对窗口客户区宽度的比例。
        height: 包围盒高度相对窗口客户区高度的比例。
    """

    x: float
    y: float
    width: float
    height: float

    @property
    def center(self) -> tuple[float, float]:
        return self.x + self.width / 2, self.y + self.height / 2


@dataclass(frozen=True)
class Text:
    """OCR 识别结果：文字与对应包围盒。

    Attributes:
        text: 识别出的文字。
        box: 文字所在的窗口比例包围盒。
    """

    text: str
    box: Box

    @property
    def x(self) -> float:
        return self.box.x

    @property
    def y(self) -> float:
        return self.box.y

    @property
    def width(self) -> float:
        return self.box.width

    @property
    def height(self) -> float:
        return self.box.height

    @property
    def center(self) -> tuple[float, float]:
        return self.box.center


@dataclass(frozen=True)
class Feature:
    """一个识别目标。

    Attributes:
        model: 使用 ONNX 检测时的模型，未使用则为 None。
        templates: 使用模板匹配时的模板列表；与 model 二选一。
        color: 使用颜色识别时的颜色，未使用则为 None。
        min_area: 颜色识别时连通区域的最小像素数。
    """

    model: OnnxModel | None = None
    templates: tuple[Template, ...] = ()
    color: Color | None = None
    min_area: int = 1

    def detect(self, image_bgr: np.ndarray, threshold: float, target: str | None = None) -> list[Match]:
        if self.model is not None:
            return detect_onnx(self.model, image_bgr, threshold, target)
        if self.color is not None:
            return detect_color(image_bgr, self.color, threshold=threshold, min_area=self.min_area)
        return detect_templates(image_bgr, list(self.templates), threshold)


_feature_cache: dict[Path, tuple[int, Feature]] = {}


class VisionBase(ScriptSupport):
    """各识别分组共用的画面与结果处理。"""

    def _find_best(
        self,
        feature: Feature,
        threshold: float,
        region: Region | None,
        window: WindowInfo | int | None,
        target: str | None = None,
    ) -> Box | None:
        results = self._detect(feature, threshold, region, window, target)

        if not results:
            return None

        return max(results, key=lambda item: item[0].confidence)[1]

    def _find_all(
        self,
        feature: Feature,
        threshold: float,
        region: Region | None,
        window: WindowInfo | int | None,
        target: str | None = None,
    ) -> list[Box]:
        results = self._detect(feature, threshold, region, window, target)
        results.sort(key=lambda item: item[0].confidence, reverse=True)

        return [box for _, box in results]

    def _wait(
        self,
        feature: Feature,
        threshold: float,
        time_out: float,
        region: Region | None,
        window: WindowInfo | int | None,
        target: str | None = None,
    ) -> Box | None:
        deadline = None if time_out <= 0 else time.monotonic() + time_out

        while True:
            box = self._find_best(feature, threshold, region, window, target)

            if box is not None:
                return box

            if deadline is None:
                time.sleep(POLL_INTERVAL)
                continue

            remaining = deadline - time.monotonic()

            if remaining <= 0:
                return None

            time.sleep(min(POLL_INTERVAL, remaining))

    def _click_box(self, box: Box, window: WindowInfo | int | None) -> None:
        cast(Any, self).click(*box.center, window=window)

    def _detect(
        self,
        feature: Feature,
        threshold: float,
        region: Region | None,
        window: WindowInfo | int | None,
        target: str | None = None,
    ) -> list[tuple[Match, Box]]:
        full, frame = self._capture(region, window)
        offset_x = frame.origin[0] - full.origin[0]
        offset_y = frame.origin[1] - full.origin[1]
        matches = feature.detect(frame.to_bgr(), threshold, target)
        results: list[tuple[Match, Box]] = []

        for match in matches:
            box = match_to_box(match, offset_x, offset_y, full.width, full.height)

            if box is not None:
                results.append((match, box))

        return results

    def _capture(
        self,
        region: Region | None,
        window: WindowInfo | int | None,
    ) -> tuple[Frame, Frame]:
        full = capture_frame(self._target(window), method="wgc")
        frame = full if region is None else full.cut_region(*region)

        return full, frame


def match_to_box(
    match: Match,
    offset_x: int,
    offset_y: int,
    full_width: int,
    full_height: int,
) -> Box | None:
    x1 = min(max(offset_x + match.x1, 0.0), float(full_width))
    y1 = min(max(offset_y + match.y1, 0.0), float(full_height))
    x2 = min(max(offset_x + match.x2, 0.0), float(full_width))
    y2 = min(max(offset_y + match.y2, 0.0), float(full_height))

    if x2 <= x1 or y2 <= y1:
        return None

    return Box(
        x1 / full_width,
        y1 / full_height,
        (x2 - x1) / full_width,
        (y2 - y1) / full_height,
    )


def load_feature_path(path: Path) -> Feature:
    stamp = path.stat().st_mtime_ns
    cached = _feature_cache.get(path)

    if cached is not None and cached[0] == stamp:
        return cached[1]

    loaded = _read_feature(path)
    _feature_cache[path] = (stamp, loaded)

    return loaded


def resolve_feature(feature: str) -> Path:
    name = feature.strip()

    if not name:
        raise ValueError("feature 不能为空")

    raw = Path(name).expanduser()
    names = [raw]

    if raw.suffix == "":
        names.extend(raw.with_name(raw.name + suffix) for suffix in _FEATURE_SUFFIXES)

    for candidate in names:
        if candidate.is_absolute():
            if candidate.exists():
                return candidate.resolve()

            continue

        for root in _feature_roots():
            path = root / candidate

            if path.exists():
                return path.resolve()

    raise FileNotFoundError(
        f"找不到识别目标 {feature!r}：支持 ONNX、模板图片或图片目录，相对路径会从脚本目录、当前目录及其 features 目录查找"
    )


def _feature_roots() -> list[Path]:
    roots: list[Path] = []
    script = sys.modules.get("autotask_user_script")
    script_file = getattr(script, "__file__", None)

    if isinstance(script_file, str):
        script_dir = Path(script_file).resolve().parent
        roots.extend([script_dir, script_dir / "features"])

    cwd = Path.cwd()
    roots.extend([cwd, cwd / "features"])

    return roots


def _read_feature(path: Path) -> Feature:
    if path.is_dir():
        images = sorted(file for file in path.iterdir() if file.is_file() and file.suffix.lower() in _IMAGE_SUFFIXES)

        if not images:
            raise ValueError(f"识别目标目录中没有模板图片：{path}")

        return Feature(templates=tuple(load_templates(images)))

    suffix = path.suffix.lower()

    if suffix == ".onnx":
        return Feature(model=load_onnx(path))

    if suffix in _IMAGE_SUFFIXES:
        return Feature(templates=tuple(load_templates([path])))

    raise ValueError(f"不支持的识别目标格式：{path}（支持 .onnx 与模板图片）")
