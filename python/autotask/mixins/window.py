"""窗口查找能力。"""

import time

from ..utils.window import WindowInfo, WindowQuery
from .base import ScriptSupport


class WindowMixin(ScriptSupport):
    """窗口相关方法。"""

    def find_windows(
        self,
        text: str | None = None,
        *,
        case_sensitive: bool = False,
        class_name: str | None = None,
        regex: bool = False,
        visible_only: bool = True,
    ) -> list[WindowInfo]:
        """查找所有匹配的顶层窗口。

        Args:
            text: 标题要包含的文本；为 `None` 时不按标题过滤。
            case_sensitive: 大小写敏感，默认不敏感。
            class_name: 精确匹配窗口类名，例如 `"Notepad"`。
            regex: 把 `text` 当作正则表达式（`re.search` 语义）。
            visible_only: 只返回可见窗口，默认 True。

        Returns:
            按窗口 Z 序（从上到下）排列的匹配结果，没有匹配时返回空列表。
        """
        return WindowQuery(
            text,
            case_sensitive=case_sensitive,
            class_name=class_name,
            regex=regex,
            visible_only=visible_only,
        ).find_windows()

    def find_window(
        self,
        text: str | None = None,
        *,
        case_sensitive: bool = False,
        class_name: str | None = None,
        regex: bool = False,
        visible_only: bool = True,
    ) -> WindowInfo | None:
        """查找第一个匹配的窗口，没有匹配时返回 `None`。

        Args:
            text: 标题要包含的文本；为 `None` 时不按标题过滤。
            case_sensitive: 大小写敏感，默认不敏感。
            class_name: 精确匹配窗口类名，例如 `"Notepad"`。
            regex: 把 `text` 当作正则表达式（`re.search` 语义）。
            visible_only: 只返回可见窗口，默认 True。
        """
        return WindowQuery(
            text,
            case_sensitive=case_sensitive,
            class_name=class_name,
            regex=regex,
            visible_only=visible_only,
        ).find_window()

    def wait_window(
        self,
        text: str | None = None,
        *,
        case_sensitive: bool = False,
        class_name: str | None = None,
        interval: float = 0.2,
        regex: bool = False,
        time_out: float = 10,
        visible_only: bool = True,
    ) -> WindowInfo | None:
        """等待窗口出现，超时返回 None。


        Args:
            text: 标题要包含的文本；为 `None` 时不按标题过滤。
            case_sensitive: 大小写敏感，默认不敏感。
            class_name: 精确匹配窗口类名，例如 `"Notepad"`。
            interval: 轮询间隔，默认 0.2。
            regex: 把 `text` 当作正则表达式（`re.search` 语义）。
            time_out: 超时时间，默认 10，0 表示无限等待。
            visible_only: 只返回可见窗口，默认 True。
        """
        deadline = None if time_out <= 0 else time.monotonic() + time_out

        while True:
            window = self.find_window(
                text,
                case_sensitive=case_sensitive,
                class_name=class_name,
                regex=regex,
                visible_only=visible_only,
            )

            if window is not None:
                return window
            if deadline is not None and time.monotonic() >= deadline:
                return None

            time.sleep(max(interval, 0.01))
