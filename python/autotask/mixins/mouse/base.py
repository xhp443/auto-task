"""鼠标操作能力。"""

import time

from ...utils.config import current
from ...utils.window import WindowInfo
from ..base import ScriptSupport
from .backend import BaseMouse, MouseButton
from .lghub import LghubMouse
from .post_message import PostMessageMouse
from .send_input import SendInputMouse

_senders: dict[tuple[str, int], BaseMouse] = {}


class MouseMixin(ScriptSupport):
    """鼠标相关方法。"""

    def click(
        self,
        x: float,
        y: float,
        button: MouseButton = "left",
        *,
        window: int | WindowInfo | None = None,
        after_sleep: float = 0.1,
    ) -> None:
        """在指定坐标点击鼠标（按下并抬起）。

        Args:
            x: 横坐标，目标窗口客户区比例 0~1。
            y: 纵坐标，目标窗口客户区比例 0~1。
            button: 鼠标按键。
            window: 目标窗口，不传时用脚本的默认窗口。
            after_sleep: 操作后的等待时间。
        """
        _mouse(self._target(window)).click(x, y, button)

        if after_sleep > 0:
            time.sleep(after_sleep)

    def mouse_down(
        self,
        x: float,
        y: float,
        button: MouseButton = "left",
        *,
        window: int | WindowInfo | None = None,
        after_sleep: float = 0.1,
    ) -> None:
        """只按下鼠标按键，配合 `move_to` 与 `mouse_up` 完成按住拖拽。"""
        _mouse(self._target(window)).mouse_down(x, y, button)

        if after_sleep > 0:
            time.sleep(after_sleep)

    def mouse_up(
        self,
        x: float,
        y: float,
        button: MouseButton = "left",
        *,
        window: int | WindowInfo | None = None,
        after_sleep: float = 0.1,
    ) -> None:
        """只抬起鼠标按键，与 `mouse_down` 配对。"""
        _mouse(self._target(window)).mouse_up(x, y, button)

        if after_sleep > 0:
            time.sleep(after_sleep)

    def move_to(
        self,
        x: float,
        y: float,
        *,
        duration: float = 0,
        window: int | WindowInfo | None = None,
        after_sleep: float = 0.1,
    ) -> None:
        """把鼠标移动到指定坐标，`duration` 为移动耗时，0 表示瞬间到位。"""
        _mouse(self._target(window)).move_to(x, y, duration)

        if after_sleep > 0:
            time.sleep(after_sleep)

    def swipe(
        self,
        from_x: float,
        from_y: float,
        to_x: float,
        to_y: float,
        *,
        duration: float = 0.5,
        window: int | WindowInfo | None = None,
        after_sleep: float = 0.1,
    ) -> None:
        """从起点滑动到终点（按住左键拖拽）。"""
        _mouse(self._target(window)).swipe(from_x, from_y, to_x, to_y, duration)

        if after_sleep > 0:
            time.sleep(after_sleep)

    def scroll(
        self,
        x: float,
        y: float,
        count: int = 1,
        *,
        window: int | WindowInfo | None = None,
        after_sleep: float = 0.1,
    ) -> None:
        """在指定坐标滚动滚轮，正数向下、负数向上。"""
        _mouse(self._target(window)).scroll(x, y, count)

        if after_sleep > 0:
            time.sleep(after_sleep)


def _mouse(hwnd: int) -> BaseMouse:
    """按全局设置选择鼠标后端，同一个窗口复用同一个实例。"""
    method = current().input_method

    # `mouse_down` 与 `mouse_up` 要落在同一个后端上，按（方式，窗口）缓存
    key = (method, hwnd)

    sender = _senders.get(key)
    if sender is not None:
        return sender

    match method:
        case "post_message":
            created: BaseMouse = PostMessageMouse(hwnd)
        case "send_input":
            created = SendInputMouse(hwnd)
        case "lghub":
            created = LghubMouse(hwnd)
        case _:
            raise NotImplementedError(f"交互方式 {method} 尚未实现")

    _senders[key] = created

    return created
