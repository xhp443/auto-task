"""鼠标移动轨迹工具。"""

import math
import random
import time
from collections.abc import Iterator

import win32gui

# 相邻两步的目标间隔
STEP = 0.01
# 弧线弯曲程度（相对距离）与最大偏移（像素）
CURVE = 0.06
BEND_MAX = 50
# 距离太短时直接到位，加曲线和缓动反而奇怪
SHORT = 4


def position() -> tuple[int, int]:
    """当前指针的屏幕坐标（物理像素）。"""
    return win32gui.GetCursorPos()


def steps(start: tuple[float, float], end: tuple[float, float], duration: float) -> Iterator[tuple[float, float]]:
    """把一次移动拆成带弧度、带加减速的若干步，最后一步一定是终点。

    Args:
        start: 起点。
        end: 终点。
        duration: 总耗时；0 表示瞬间到位。

    Yields:
        `(x, y)`，按时间表逐步产出，速度是先加速、中段最快、再减速收住的曲线。
    """
    distance = math.hypot(end[0] - start[0], end[1] - start[1])

    if duration <= 0 or distance < SHORT:
        yield end
        return

    count = max(2, round(duration / STEP))
    bend = _bend(start, end, distance)
    began = time.perf_counter()

    for index in range(1, count + 1):
        progress = index / count

        yield _bezier(start, bend, end, _ease(progress))

        deadline = began + duration * progress
        pause = deadline - time.perf_counter()

        if pause > 0:
            time.sleep(pause)


def _bend(start: tuple[float, float], end: tuple[float, float], distance: float) -> tuple[float, float]:
    """二次贝塞尔的控制点：在直线中点附近随机偏移，形成自然的弧线。"""
    mid_x = (start[0] + end[0]) / 2
    mid_y = (start[1] + end[1]) / 2

    # 弯曲量留一个下限，避免长距离移动随机到接近直线
    limit = min(distance * CURVE, BEND_MAX)
    offset = random.choice((-1.0, 1.0)) * random.uniform(0.2, 1.0) * limit

    # 法向量 (-dy, dx)：偏移方向垂直于直线
    return mid_x + (start[1] - end[1]) / distance * offset, mid_y + (end[0] - start[0]) / distance * offset


def _ease(progress: float) -> float:
    """缓入缓出：速度呈钟形，起步与收尾慢、中间快。"""
    return progress * progress * (3 - 2 * progress)


def _bezier(
    start: tuple[float, float],
    bend: tuple[float, float],
    end: tuple[float, float],
    t: float,
) -> tuple[float, float]:
    """二次贝塞尔曲线上的点。"""
    remain = 1 - t
    weight_start = remain * remain
    weight_bend = 2 * remain * t
    weight_end = t * t

    return (
        start[0] * weight_start + bend[0] * weight_bend + end[0] * weight_end,
        start[1] * weight_start + bend[1] * weight_bend + end[1] * weight_end,
    )
