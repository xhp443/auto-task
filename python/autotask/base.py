"""脚本基类。

各分类的自动化能力放在 `mixins` 子包里，这里只组合并提供脚本入口。
"""

from abc import ABC, abstractmethod
from collections.abc import Sequence
from contextlib import AbstractContextManager
from typing import Unpack

from .fields import BooleanField, FieldValues, FormField, NumberField, SelectField, TextField, load_field_values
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
        fields: Sequence[FormField] = (),
    ) -> None:
        """
        Args:
            name: 脚本标题。
            description: 脚本说明。
            window: 默认目标窗口的查找条件；实例方法不传 `window` 时用它。首次使用时查找并缓存，窗口关闭后重新查找。
            fields: 任务表单的字段定义，任务页会渲染成表单，运行时用 `self.values` 读取填写的内容。
        """
        if not name.strip():
            raise ValueError("脚本名称不能为空")
        if not (window is None or isinstance(window, WindowQuery)):
            raise TypeError("window 参数类型错误")

        normalized = _normalize_fields(fields)

        self.name = name
        self.description = description
        self.window = window
        self.fields: tuple[FormField, ...] = normalized
        self.values = FieldValues(normalized, load_field_values())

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


def _normalize_fields(fields: Sequence[FormField]) -> tuple[FormField, ...]:
    if isinstance(fields, (str, bytes)) or not isinstance(fields, Sequence):
        raise TypeError("fields 必须是字段定义的列表或元组")

    items = tuple(fields)
    keys: set[str] = set()

    for item in items:
        if not isinstance(item, (TextField, NumberField, BooleanField, SelectField)):
            raise TypeError(f"fields 里有不支持的字段定义：{item!r}")
        if not item.key.strip():
            raise ValueError("表单字段的 key 不能为空")
        if item.key in keys:
            raise ValueError(f"表单字段的 key 不能重复：{item.key}")
        if isinstance(item, SelectField) and item.default and item.options and item.default not in item.options:
            raise ValueError(f"表单字段 {item.key} 的默认值不在可选项里：{item.default!r}")

        keys.add(item.key)

    return items
