"""驱动鼠标：通过罗技 G HUB 虚拟总线发出真实鼠标报告。

注意：
- 需要本机安装并运行 Logitech G HUB；每次操作前都会把目标窗口切到前台，会抢走用户的焦点。
- 虚拟总线只支持相对移动，绝对坐标靠闭环逼近（读取实际光标位置反复修正）。
  系统指针加速会把相对位移放大，所以每轮只按剩余距离的比例走，
  被放过头时再自动缩小比例，避免在目标两侧来回震荡。
- 事件与真实硬件一致（不带 `LLKHF_INJECTED`），游戏与 Raw Input 程序也能收到。
"""

import math
import time
from typing import override

from ...utils.window import activate
from .._lghub import BTN_LEFT, BTN_MIDDLE, BTN_RIGHT, device
from ._motion import position, steps
from .backend import BaseMouse, MouseButton

_BUTTONS = {"left": BTN_LEFT, "right": BTN_RIGHT, "middle": BTN_MIDDLE}

# 每轮走剩余距离的这个比例：系统加速放大 4~5 倍时仍能收敛（直接发 100px 会震荡）
_GAIN = 0.2
# 检测到超调时比例最多缩到这里；再小会让收敛变慢
_MIN_GAIN = 0.05
# 单轮最大位移，避免一次报告挪太远
_MAX_STEP = 100
_TOLERANCE = 2
_SETTLE_INTERVAL = 0.008
_MAX_ROUNDS = 160


class LghubMouse(BaseMouse):
    """绑定到一个窗口的驱动级鼠标。"""

    @override
    def _mouse_down(self, x: float, y: float, button: MouseButton = "left") -> None:
        activate(self.hwnd)
        self._approach(x, y)
        device().set_button(_BUTTONS[button], True)

    @override
    def _mouse_up(self, x: float, y: float, button: MouseButton = "left") -> None:
        activate(self.hwnd)
        self._approach(x, y)
        device().set_button(_BUTTONS[button], False)

    @override
    def _move_to(self, x: float, y: float, duration: float) -> None:
        activate(self.hwnd)

        if duration > 0:
            for px, py in steps(position(), (x, y), duration):
                self._nudge(px, py)

        self._approach(x, y)

    @override
    def _scroll(self, x: float, y: float, count: int) -> None:
        activate(self.hwnd)
        self._approach(x, y)

        # 上层约定正数向下，驱动 wheel 正数向上
        device().wheel(-int(count))

    def _nudge(self, x: float, y: float) -> None:
        """朝路径上的当前点挪一步，用实际位置修正指针加速带来的偏差。"""
        current_x, current_y = position()
        dx = round(x - current_x)
        dy = round(y - current_y)

        if dx == 0 and dy == 0:
            return

        device().move(
            max(-_MAX_STEP, min(_MAX_STEP, dx)),
            max(-_MAX_STEP, min(_MAX_STEP, dy)),
        )

    def _approach(self, x: float, y: float) -> None:
        """闭环逼近绝对目标，直到进入容差。"""
        target_x, target_y = round(x), round(y)
        target = device()
        gain = _GAIN
        previous_distance: float | None = None

        for _ in range(_MAX_ROUNDS):
            current_x, current_y = position()
            dx = target_x - current_x
            dy = target_y - current_y

            if abs(dx) <= _TOLERANCE and abs(dy) <= _TOLERANCE:
                return

            distance = math.hypot(dx, dy)

            # 距离没缩短说明这一步被系统加速放过头了，缩小比例再试
            if previous_distance is not None and distance >= previous_distance:
                gain = max(_MIN_GAIN, gain / 2)

            previous_distance = distance

            target.move(_step(dx, gain), _step(dy, gain))
            time.sleep(_SETTLE_INTERVAL)

        current_x, current_y = position()

        if abs(target_x - current_x) <= _TOLERANCE and abs(target_y - current_y) <= _TOLERANCE:
            return

        raise RuntimeError(f"驱动鼠标未能移动到 ({target_x}, {target_y})，当前在 ({current_x}, {current_y})")


def _step(delta: int, gain: float) -> int:
    """按剩余距离的比例算这一轮该走多少；已经在容差内就返回 0。"""
    if abs(delta) <= _TOLERANCE:
        return 0

    step = round(delta * gain)

    if step == 0:
        step = 1 if delta > 0 else -1

    return max(-_MAX_STEP, min(_MAX_STEP, step))
