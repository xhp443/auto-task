"""识别单张图片里的文字。

由 Tauri 以 `python -m autotask.cli.ocr` 调用，从 stdin 读取 `{"image": "<base64 PNG>"}`，
把识别到的文本按识别顺序写成 JSON 到 stdout：`{"lines": ["...", "..."]}`。
"""

import base64
import contextlib
import io
import json
import sys

import cv2
import numpy as np
from PIL import Image

from ..utils.detect import load_ocr_engine, recognize_text


def _decode(image: str) -> np.ndarray:
    """把 base64 图片（可以带 data URL 前缀）转成 BGR 数组。"""
    raw = image.split(",", 1)[-1]

    with Image.open(io.BytesIO(base64.b64decode(raw))) as picture:
        rgb = np.array(picture.convert("RGB"))

    return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)


def main() -> int:
    try:
        payload = json.load(sys.stdin)
        image = _decode(str(payload["image"]))
    except (AttributeError, KeyError, OSError, TypeError, ValueError) as error:
        print(f"无法读取输入图片：{error}", file=sys.stderr)
        return 2

    # 引擎初始化可能会往 stdout 打印内容，转到缓冲区避免污染输出的 JSON
    with contextlib.redirect_stdout(io.StringIO()):
        matches = recognize_text(load_ocr_engine(), image)

    print(json.dumps({"lines": [match.label for match in matches]}, ensure_ascii=False), flush=True)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
