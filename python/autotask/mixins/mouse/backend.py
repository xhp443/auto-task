"""鼠标公共接口。"""

import time
from abc import ABC, abstractmethod
from typing import Literal

from ...utils.window import client_rect

MouseButton = Literal["left", "middle", "right"]

# 按下与抬起之间的间隔，太短的话部分程序会当成一次拖动
CLICK_HOLD = 0.02


class BaseMouse(ABC):
    """绑定到一个窗口的鼠标后端。"""

    def __init__(self, hwnd: int) -> None:
        self._hwnd = hwnd

    @property
    def hwnd(self) -> int:
        """目标窗口句柄。"""
        return self._hwnd

    def click(self, x: float, y: float, button: MouseButton = "left") -> None:
        """在指定坐标点击（按下并抬起）。"""
        screen_x, screen_y = self._to_screen(x, y)

        self._mouse_down(screen_x, screen_y, button)
        time.sleep(CLICK_HOLD)
        self._mouse_up(screen_x, screen_y, button)

    def mouse_down(self, x: float, y: float, button: MouseButton = "left") -> None:
        """在指定坐标按下鼠标按键。"""
        self._mouse_down(*self._to_screen(x, y), button)

    def mouse_up(self, x: float, y: float, button: MouseButton = "left") -> None:
        """在指定坐标抬起鼠标按键。"""
        self._mouse_up(*self._to_screen(x, y), button)

    def move_to(self, x: float, y: float, duration: float = 0) -> None:
        """把鼠标移动到指定坐标，`duration` 为移动耗时。"""
        self._move_to(*self._to_screen(x, y), duration)

    def swipe(
        self,
        from_x: float,
        from_y: float,
        to_x: float,
        to_y: float,
        duration: float = 0.5,
    ) -> None:
        """从起点按住左键拖到终点。"""
        start = self._to_screen(from_x, from_y)
        end = self._to_screen(to_x, to_y)

        self._mouse_down(*start, "left")

        try:
            self._drag(*start, *end, duration)
        finally:
            self._mouse_up(*end, "left")

    def scroll(self, x: float, y: float, count: int = 1) -> None:
        """在指定坐标滚动滚轮，正数向下。"""
        self._scroll(*self._to_screen(x, y), count)

    @abstractmethod
    def _mouse_down(self, x: float, y: float, button: MouseButton) -> None:
        """在屏幕坐标按下鼠标按键。"""

    @abstractmethod
    def _mouse_up(self, x: float, y: float, button: MouseButton) -> None:
        """在屏幕坐标抬起鼠标按键。"""

    @abstractmethod
    def _move_to(self, x: float, y: float, duration: float) -> None:
        """移动到屏幕坐标。"""

    @abstractmethod
    def _scroll(self, x: float, y: float, count: int) -> None:
        """在屏幕坐标滚动滚轮。"""

    def _drag(self, from_x: float, from_y: float, to_x: float, to_y: float, duration: float) -> None:
        """按住状态下移动到终点，默认与普通移动一致。"""
        self._move_to(to_x, to_y, duration)

    def _to_screen(self, x: float, y: float) -> tuple[float, float]:
        """把目标窗口客户区的比例坐标（0~1）换成屏幕物理像素。"""
        if not (0 <= x <= 1 and 0 <= y <= 1):
            raise ValueError(f"坐标应为目标窗口客户区的比例（0~1），收到 {x}, {y}")

        left, top, right, bottom = client_rect(self.hwnd)

        return left + x * (right - left), top + y * (bottom - top)
