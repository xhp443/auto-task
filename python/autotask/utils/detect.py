"""图像识别核心算法：ONNX 检测、模板匹配、颜色识别与屏幕文字识别。"""

import ast
import json
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

import cv2
import numpy as np

PALETTE = [
    (0, 220, 0, 255),
    (0, 140, 255, 255),
    (255, 120, 0, 255),
    (255, 0, 200, 255),
    (255, 255, 0, 255),
]

Color = tuple[int, int, int]


@dataclass(frozen=True)
class Match:
    """一次识别匹配结果。

    Attributes:
        x1: 匹配框左上角的图像像素 X 坐标。
        y1: 匹配框左上角的图像像素 Y 坐标。
        x2: 匹配框右下角的图像像素 X 坐标。
        y2: 匹配框右下角的图像像素 Y 坐标。
        label: 显示标签，通常包含名称与置信度。
        color: 绘制匹配框和标签使用的 RGBA 颜色。
        confidence: 匹配置信度，范围 0~1。
    """

    x1: float
    y1: float
    x2: float
    y2: float
    label: str
    color: tuple[int, int, int, int]
    confidence: float = 1.0


@dataclass(frozen=True)
class Template:
    """加载后的模板图片。

    Attributes:
        path: 模板图片路径。
        label_prefix: 匹配结果标签前缀；非 ASCII 文件名会使用 `#序号`。
        image: 模板图像，BGR 格式的 numpy 数组。
        color: 绘制匹配框和标签使用的 RGBA 颜色。
    """

    path: str
    label_prefix: str
    image: np.ndarray
    color: tuple[int, int, int, int]


@dataclass(frozen=True)
class OnnxModel:
    """加载后的 ONNX 检测模型。

    Attributes:
        session: ONNX Runtime 推理会话。
        input_name: 模型输入节点名称。
        input_width: 模型输入宽度。
        input_height: 模型输入高度。
        names: 类别 ID 到类别名称的映射。
        class_count: 模型类别数量。
    """

    session: Any
    input_name: str
    input_width: int
    input_height: int
    names: dict[int, str]
    class_count: int


def load_onnx(path: str | Path) -> OnnxModel:
    import onnxruntime as ort_module

    ort: Any = ort_module
    available = set(ort.get_available_providers())
    preferred = [
        provider
        for provider in (
            "TensorrtExecutionProvider",
            "CUDAExecutionProvider",
            "DmlExecutionProvider",
            "CPUExecutionProvider",
        )
        if provider in available
    ]
    if not preferred:
        preferred = ["CPUExecutionProvider"]

    file = str(path)

    try:
        session = ort.InferenceSession(file, providers=preferred)
    except Exception:  # noqa: BLE001 - GPU provider 初始化失败时退回 CPU
        session = ort.InferenceSession(file, providers=["CPUExecutionProvider"])

    input_meta = session.get_inputs()[0]
    shape = input_meta.shape
    input_height = shape[2] if len(shape) > 2 and isinstance(shape[2], int) and shape[2] > 0 else 640
    input_width = shape[3] if len(shape) > 3 and isinstance(shape[3], int) and shape[3] > 0 else 640
    names = _model_names(session)
    metadata = session.get_modelmeta().custom_metadata_map or {}
    nc = metadata.get("nc")

    if isinstance(nc, str) and nc.isdigit():
        class_count = int(nc)
    elif isinstance(nc, int):
        class_count = nc
    else:
        class_count = max(names) + 1 if names else 0

    return OnnxModel(session, input_meta.name, input_width, input_height, names, class_count)


def _model_names(session: Any) -> dict[int, str]:
    metadata = session.get_modelmeta().custom_metadata_map
    raw = metadata.get("names") if metadata else None

    if not isinstance(raw, str):
        return {}

    try:
        value = ast.literal_eval(raw)
    except (SyntaxError, ValueError):
        try:
            value = json.loads(raw)
        except json.JSONDecodeError:
            return {}

    if isinstance(value, dict):
        return {int(key): str(name) for key, name in value.items()}
    if isinstance(value, list):
        return {index: str(name) for index, name in enumerate(value)}

    return {}


def _letterbox(image: np.ndarray, width: int, height: int) -> tuple[np.ndarray, float, int, int]:
    source_height, source_width = image.shape[:2]
    scale = min(width / source_width, height / source_height)
    resized_width = max(1, round(source_width * scale))
    resized_height = max(1, round(source_height * scale))
    resized = cv2.resize(image, (resized_width, resized_height), interpolation=cv2.INTER_LINEAR)
    pad_x = (width - resized_width) // 2
    pad_y = (height - resized_height) // 2
    canvas = np.full((height, width, 3), 114, dtype=np.uint8)
    canvas[pad_y : pad_y + resized_height, pad_x : pad_x + resized_width] = resized
    rgb = cv2.cvtColor(canvas, cv2.COLOR_BGR2RGB)
    tensor = rgb.astype(np.float32).transpose(2, 0, 1)[None] / 255.0

    return np.ascontiguousarray(tensor), scale, pad_x, pad_y


def _nms(boxes: np.ndarray, scores: np.ndarray, threshold: float = 0.45) -> list[int]:
    if len(boxes) == 0:
        return []

    x1 = boxes[:, 0]
    y1 = boxes[:, 1]
    x2 = boxes[:, 2]
    y2 = boxes[:, 3]
    areas = np.maximum(0, x2 - x1) * np.maximum(0, y2 - y1)
    order = scores.argsort()[::-1]
    keep: list[int] = []

    while order.size > 0:
        index = int(order[0])
        keep.append(index)

        if order.size == 1:
            break

        rest = order[1:]
        inter_x1 = np.maximum(x1[index], x1[rest])
        inter_y1 = np.maximum(y1[index], y1[rest])
        inter_x2 = np.minimum(x2[index], x2[rest])
        inter_y2 = np.minimum(y2[index], y2[rest])
        inter = np.maximum(0, inter_x2 - inter_x1) * np.maximum(0, inter_y2 - inter_y1)
        iou = inter / np.maximum(1e-9, areas[index] + areas[rest] - inter)
        order = rest[iou <= threshold]

    return keep


def _parse_predictions(
    prediction: np.ndarray,
    model: OnnxModel,
    scale: float,
    pad_x: int,
    pad_y: int,
    threshold: float = 0.25,
) -> list[tuple[float, float, float, float, float, int]]:
    if prediction.ndim == 3:
        prediction = prediction[0]
    if prediction.size == 0:
        return []

    if (
        prediction.ndim == 2
        and prediction.shape[1] == 6
        and np.all(prediction[:, 4] >= 0)
        and np.all(prediction[:, 4] <= 1)
        and np.all(np.isfinite(prediction[:, 5]))
        and np.all(prediction[:, 5] == np.floor(prediction[:, 5]))
    ):
        boxes = prediction[:, :4].astype(np.float32)
        scores = prediction[:, 4].astype(np.float32)
        classes = prediction[:, 5].astype(np.int32)
        return _letterbox_to_screen(boxes, scores, classes, scale, pad_x, pad_y, threshold)

    rows = prediction
    if rows.ndim != 2:
        return []
    if rows.shape[0] < rows.shape[1]:
        rows = rows.T

    if rows.shape[1] < 5:
        return []

    boxes = rows[:, :4].astype(np.float32)
    if model.class_count > 0 and rows.shape[1] == 5 + model.class_count:
        objectness = rows[:, 4]
        class_scores = rows[:, 5:]
        class_ids = class_scores.argmax(axis=1)
        confidence = objectness * class_scores[np.arange(len(rows)), class_ids]
    else:
        class_scores = rows[:, 4:]
        class_ids = class_scores.argmax(axis=1)
        confidence = class_scores[np.arange(len(rows)), class_ids]

    mask = confidence >= threshold
    if not np.any(mask):
        return []

    boxes = boxes[mask]
    confidence = confidence[mask]
    class_ids = class_ids[mask].astype(np.int32)
    xyxy = np.empty_like(boxes)
    xyxy[:, 0] = boxes[:, 0] - boxes[:, 2] / 2
    xyxy[:, 1] = boxes[:, 1] - boxes[:, 3] / 2
    xyxy[:, 2] = boxes[:, 0] + boxes[:, 2] / 2
    xyxy[:, 3] = boxes[:, 1] + boxes[:, 3] / 2

    return _letterbox_to_screen(xyxy, confidence, class_ids, scale, pad_x, pad_y, threshold)


def _letterbox_to_screen(
    boxes: np.ndarray,
    scores: np.ndarray,
    classes: np.ndarray,
    scale: float,
    pad_x: int,
    pad_y: int,
    threshold: float,
) -> list[tuple[float, float, float, float, float, int]]:
    mask = scores >= threshold
    if not np.any(mask):
        return []

    boxes = boxes[mask]
    scores = scores[mask]
    classes = classes[mask]
    boxes[:, [0, 2]] = (boxes[:, [0, 2]] - pad_x) / scale
    boxes[:, [1, 3]] = (boxes[:, [1, 3]] - pad_y) / scale

    results: list[tuple[float, float, float, float, float, int]] = []
    for class_id in np.unique(classes):
        index = np.where(classes == class_id)[0]
        keep = _nms(boxes[index], scores[index])
        for position in keep:
            source = index[position]
            results.append(
                (
                    float(boxes[source, 0]),
                    float(boxes[source, 1]),
                    float(boxes[source, 2]),
                    float(boxes[source, 3]),
                    float(scores[source]),
                    int(class_id),
                )
            )

    return results


def detect_onnx(
    model: OnnxModel,
    image_bgr: np.ndarray,
    threshold: float = 0.25,
    target: str | None = None,
) -> list[Match]:
    tensor, scale, pad_x, pad_y = _letterbox(image_bgr, model.input_width, model.input_height)
    outputs = model.session.run(None, {model.input_name: tensor})
    matches: list[Match] = []
    needle = target.strip().casefold() if target else None

    for x1, y1, x2, y2, confidence, class_id in _parse_predictions(outputs[0], model, scale, pad_x, pad_y, threshold):
        name = model.names.get(class_id, str(class_id))

        if needle is not None and name.casefold() != needle:
            continue

        color = PALETTE[class_id % len(PALETTE)]
        matches.append(Match(x1, y1, x2, y2, f"{name} {confidence:.2f}", color, float(confidence)))

    return matches


def load_templates(paths: list[str] | list[Path]) -> list[Template]:
    templates: list[Template] = []

    for index, path in enumerate(paths):
        file = str(path)
        image = cv2.imdecode(np.fromfile(file, dtype=np.uint8), cv2.IMREAD_COLOR)

        if image is None:
            raise RuntimeError(f"无法读取模板图片：{file}")

        name = Path(file).name
        label_prefix = name if name.isascii() else f"#{index + 1}"
        templates.append(Template(file, label_prefix, image, PALETTE[index % len(PALETTE)]))

    return templates


def detect_templates(screen: np.ndarray, templates: list[Template], threshold: float = 0.8) -> list[Match]:
    screen_height, screen_width = screen.shape[:2]
    matches: list[Match] = []

    for template in templates:
        template_height, template_width = template.image.shape[:2]

        if template_height > screen_height or template_width > screen_width:
            continue

        result = cv2.matchTemplate(screen, template.image, cv2.TM_CCOEFF_NORMED)
        ys, xs = np.where(result >= threshold)

        if len(xs) == 0:
            continue

        scores = result[ys, xs]
        if len(xs) > 5000:
            top = np.argpartition(scores, -5000)[-5000:]
            xs = xs[top]
            ys = ys[top]
            scores = scores[top]

        order = np.argsort(scores)[::-1]
        accepted: list[tuple[int, int, int, int]] = []
        area = template_width * template_height

        for position in order:
            x = int(xs[position])
            y = int(ys[position])
            score = float(scores[position])
            x2 = x + template_width
            y2 = y + template_height
            overlap = False

            for bx1, by1, bx2, by2 in accepted:
                ix1 = max(x, bx1)
                iy1 = max(y, by1)
                ix2 = min(x2, bx2)
                iy2 = min(y2, by2)

                if ix2 > ix1 and iy2 > iy1 and (ix2 - ix1) * (iy2 - iy1) / area > 0.3:
                    overlap = True
                    break

            if overlap:
                continue

            accepted.append((x, y, x2, y2))
            matches.append(Match(x, y, x2, y2, f"{template.label_prefix} {score:.2f}", template.color, score))

            if len(accepted) >= 200:
                break

    return matches


def parse_color(value: object) -> tuple[int, int, int]:
    """把 `(r, g, b)` 解析成 RGB 三元组。"""
    if not isinstance(value, (tuple, list)) or len(value) != 3:
        raise TypeError(f"颜色必须是 (r, g, b) 三元组：{value!r}")

    channels: list[int] = []

    for channel in value:
        if isinstance(channel, bool) or not isinstance(channel, (int, np.integer)):
            raise TypeError(f"颜色通道必须是 0~255 的整数：{value!r}")

        number = int(channel)

        if not 0 <= number <= 255:
            raise ValueError(f"颜色通道必须在 0~255 之间：{value!r}")

        channels.append(number)

    return (channels[0], channels[1], channels[2])


def _format_rgb(rgb: tuple[int, int, int]) -> str:
    return f"({rgb[0]}, {rgb[1]}, {rgb[2]})"


def detect_color(
    image_bgr: np.ndarray,
    color: Color,
    *,
    threshold: float = 1,
    min_area: int = 1,
) -> list[Match]:
    """在画面中查找符合颜色的连通区域，返回像素包围盒，按区域面积从大到小排列。

    Args:
        image_bgr: BGR 格式画面。
        color: 具体颜色 `(r, g, b)`。
        threshold: 颜色的相似度阈值 0~1；1 表示每个通道完全相同，其余值按单通道最大允许偏差 `(1 - threshold) * 255` 匹配。
        min_area: 连通区域的最小像素数，小于该值的色块会被忽略。
    """
    if not 0 <= threshold <= 1:
        raise ValueError(f"颜色相似度阈值必须在 0~1 之间：{threshold}")
    if min_area < 1:
        raise ValueError(f"最小像素数必须大于 0：{min_area}")

    rgb = parse_color(color)
    tolerance = round((1.0 - threshold) * 255)
    lower = (
        max(0, rgb[0] - tolerance),
        max(0, rgb[1] - tolerance),
        max(0, rgb[2] - tolerance),
    )
    upper = (
        min(255, rgb[0] + tolerance),
        min(255, rgb[1] + tolerance),
        min(255, rgb[2] + tolerance),
    )
    lower_bgr = np.array([lower[2], lower[1], lower[0]], dtype=np.uint8)
    upper_bgr = np.array([upper[2], upper[1], upper[0]], dtype=np.uint8)
    mask = cv2.inRange(image_bgr, lower_bgr, upper_bgr)

    if cv2.countNonZero(mask) == 0:
        return []

    count, _, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    components: list[tuple[int, int, int, int, int]] = []

    for label in range(1, count):
        x, y, width, height, area = (int(value) for value in stats[label])

        if area >= min_area:
            components.append((x, y, width, height, area))

    if not components:
        return []

    components.sort(key=lambda item: item[4], reverse=True)
    label_text = _format_rgb(rgb)
    label_color = (rgb[0], rgb[1], rgb[2], 255)
    matches: list[Match] = []

    for x, y, width, height, area in components[:200]:
        matches.append(
            Match(
                float(x),
                float(y),
                float(x + width),
                float(y + height),
                f"{label_text} {area}px",
                label_color,
                1.0,
            )
        )

    return matches


class TextDetector:
    """用 RapidOCR 识别屏幕文字，并按正则过滤。"""

    def __init__(self, engine: Any, pattern: re.Pattern[str]) -> None:
        self._engine = engine
        self._pattern = pattern

    def __call__(self, image_bgr: np.ndarray) -> list[Match]:
        output = self._engine(image_bgr)
        boxes = getattr(output, "boxes", None)
        txts = getattr(output, "txts", None)
        scores = getattr(output, "scores", None)

        if boxes is None or not txts:
            return []

        matches: list[Match] = []

        for index, (box, text) in enumerate(zip(boxes, txts, strict=False)):
            text = str(text)

            if not self._pattern.search(text):
                continue

            points = np.asarray(box, dtype=np.float32).reshape(-1, 2)
            if len(points) == 0:
                continue

            x1 = float(points[:, 0].min())
            y1 = float(points[:, 1].min())
            x2 = float(points[:, 0].max())
            y2 = float(points[:, 1].max())
            score = float(scores[index]) if scores is not None and index < len(scores) else None
            label = f"{text} {score:.2f}" if score is not None else text
            confidence = 1.0 if score is None else score
            matches.append(Match(x1, y1, x2, y2, label, PALETTE[len(matches) % len(PALETTE)], confidence))

        return matches


def load_text_matcher(pattern: str) -> TextDetector:
    return TextDetector(load_ocr_engine(), re.compile(pattern))


@lru_cache(maxsize=1)
def load_ocr_engine() -> Any:
    from rapidocr import RapidOCR

    return RapidOCR(params={"Global.log_level": "error"})


def recognize_text(
    engine: Any,
    image_bgr: np.ndarray,
    *,
    match: str | None = None,
    threshold: float = 0.8,
) -> list[Match]:
    """识别画面里的文字，返回文字与像素包围盒，可过滤置信度与正则匹配的文本。"""
    output = engine(image_bgr)
    boxes = getattr(output, "boxes", None)
    txts = getattr(output, "txts", None)
    scores = getattr(output, "scores", None)

    if boxes is None or not txts:
        return []

    results: list[Match] = []
    pattern = re.compile(match, re.IGNORECASE) if match else None

    for index, (box, text) in enumerate(zip(boxes, txts, strict=False)):
        value = str(text)
        score = float(scores[index]) if scores is not None and index < len(scores) else 1.0

        if score < threshold:
            continue
        if pattern is not None and pattern.search(value) is None:
            continue

        points = np.asarray(box, dtype=np.float32).reshape(-1, 2)
        if len(points) == 0:
            continue

        x1 = float(points[:, 0].min())
        y1 = float(points[:, 1].min())
        x2 = float(points[:, 0].max())
        y2 = float(points[:, 1].max())
        results.append(Match(x1, y1, x2, y2, value, PALETTE[len(results) % len(PALETTE)], score))

    return results
