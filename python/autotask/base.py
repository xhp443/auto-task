"""脚本基类。

各分类的自动化能力放在 `mixins` 子包里，这里只组合并提供脚本入口。
"""

from abc import ABC, abstractmethod
from contextlib import AbstractContextManager
from typing import Unpack

from .mixins import (
    CaptureMixin,
    FlowMixin,
    KeyboardMixin,
    MouseMixin,
    OverlayMixin,
    VisionMixin,
    WindowMixin,
)
from .utils.config import Settings, SettingsChanges, current, override
from .utils.window import WindowQuery


class BaseScript(
    CaptureMixin,
    FlowMixin,
    KeyboardMixin,
    MouseMixin,
    OverlayMixin,
    VisionMixin,
    WindowMixin,
    ABC,
):
    """所有脚本的基类。"""

    def __init__(
        self,
        name: str,
        description: str = "",
        *,
        window: WindowQuery | None = None,
    ) -> None:
        """
        Args:
            name: 脚本标题。
            description: 脚本说明。
            window: 默认目标窗口的查找条件；实例方法不传 `window` 时用它。首次使用时查找并缓存，窗口关闭后重新查找。
        """
        if not name.strip():
            raise ValueError("脚本名称不能为空")
        if not (window is None or isinstance(window, WindowQuery)):
            raise TypeError("window 参数类型错误")

        self.name = name
        self.description = description
        self.window = window

    @property
    def settings(self) -> Settings:
        """当前生效的全局设置（交互方式、截图方式），可在设置页修改。"""
        return current()

    def override_settings(self, **changes: Unpack[SettingsChanges]) -> AbstractContextManager[Settings]:
        """临时覆盖全局设置，退出 `with` 后还原。

        ```python
        with self.override_settings(input_method="send_input"):
            self.send_key("f5", window)
        ```
        """
        return override(**changes)

    @abstractmethod
    def run(self) -> None:
        """脚本入口，由运行器调用。"""
