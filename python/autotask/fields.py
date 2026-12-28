"""任务表单：字段定义与运行时填写的表单内容。

在 `Task.__init__` 里把字段定义传给 `BaseScript`，任务页会渲染成表单；
运行时表单内容放在环境变量里传进来，脚本通过 `self.values` 按类型读取。
"""

import json
import os
import sys
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, Literal, override

# 运行任务时注入表单内容的环境变量
VALUES_ENV = "AUTOTASK_VALUES"

_TRUE_WORDS = frozenset({"1", "on", "true", "yes"})


@dataclass(frozen=True, slots=True)
class TextField:
    """单行文本输入框。"""

    key: str
    label: str = ""
    default: str = ""
    placeholder: str = ""
    description: str = ""
    required: bool = False
    type: Literal["text"] = field(default="text", init=False)


@dataclass(frozen=True, slots=True)
class NumberField:
    """数字输入框。"""

    key: str
    label: str = ""
    default: float | None = None
    min: float | None = None
    max: float | None = None
    step: float | None = None
    integer: bool = False
    unit: str = ""
    description: str = ""
    required: bool = False
    type: Literal["number"] = field(default="number", init=False)


@dataclass(frozen=True, slots=True)
class BooleanField:
    """开关。"""

    key: str
    label: str = ""
    default: bool = False
    description: str = ""
    type: Literal["boolean"] = field(default="boolean", init=False)


@dataclass(frozen=True, slots=True)
class SelectField:
    """下拉选择框。

    Attributes:
        options: 可选项，键是值、是对应的显示文本，顺序就是下拉里的顺序。
    """

    key: str
    label: str = ""
    options: Mapping[str, str] = field(default_factory=dict)
    default: str = ""
    placeholder: str = ""
    description: str = ""
    required: bool = False
    type: Literal["select"] = field(default="select", init=False)


type FormField = TextField | NumberField | BooleanField | SelectField


class Field:
    """字段定义的简写，不用逐个写字段类名。"""

    @staticmethod
    def text(
        key: str,
        label: str = "",
        *,
        default: str = "",
        placeholder: str = "",
        description: str = "",
        required: bool = False,
    ) -> TextField:
        """文本输入框。"""
        return TextField(
            key,
            label,
            default=default,
            placeholder=placeholder,
            description=description,
            required=required,
        )

    @staticmethod
    def number(
        key: str,
        label: str = "",
        *,
        default: float | None = None,
        min: float | None = None,
        max: float | None = None,
        step: float | None = None,
        integer: bool = False,
        unit: str = "",
        description: str = "",
        required: bool = False,
    ) -> NumberField:
        """数字输入框，`integer` 为 True 时按整数输入。"""
        return NumberField(
            key,
            label,
            default=default,
            min=min,
            max=max,
            step=step,
            integer=integer,
            unit=unit,
            description=description,
            required=required,
        )

    @staticmethod
    def boolean(key: str, label: str = "", *, default: bool = False, description: str = "") -> BooleanField:
        """开关。"""
        return BooleanField(key, label, default=default, description=description)

    @staticmethod
    def select(
        key: str,
        label: str = "",
        *,
        options: Mapping[str, str],
        default: str = "",
        placeholder: str = "",
        description: str = "",
        required: bool = False,
    ) -> SelectField:
        """下拉选择框，`options` 的键是值、是显示文本。"""
        return SelectField(
            key,
            label,
            options=options,
            default=default,
            placeholder=placeholder,
            description=description,
            required=required,
        )


def field_to_dict(item: FormField) -> dict[str, Any]:
    """把字段定义转成任务页表单用的 JSON 结构。"""
    data: dict[str, Any] = {"key": item.key, "label": item.label or item.key, "type": item.type}

    if item.description:
        data["description"] = item.description

    match item:
        case TextField():
            if item.default:
                data["default"] = item.default
            if item.placeholder:
                data["placeholder"] = item.placeholder
            if item.required:
                data["required"] = True
        case NumberField():
            if item.default is not None:
                data["default"] = item.default
            if item.min is not None:
                data["min"] = item.min
            if item.max is not None:
                data["max"] = item.max
            if item.step is not None:
                data["step"] = item.step
            if item.integer:
                data["integer"] = True
            if item.unit:
                data["unit"] = item.unit
            if item.required:
                data["required"] = True
        case BooleanField():
            data["default"] = item.default
        case SelectField():
            data["options"] = [{"label": label, "value": value} for value, label in item.options.items()]
            if item.default:
                data["default"] = item.default
            if item.placeholder:
                data["placeholder"] = item.placeholder
            if item.required:
                data["required"] = True

    return data


def load_field_values() -> dict[str, Any]:
    """读取运行时注入的表单内容，缺失或格式不对时按空表单处理。"""
    raw = os.environ.get(VALUES_ENV, "")

    if not raw.strip():
        return {}

    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        print(f"[warn] 无法解析 {VALUES_ENV}，使用默认值", file=sys.stderr, flush=True)

        return {}

    return dict(data) if isinstance(data, dict) else {}


class FieldValues:
    """任务运行时表单里填写的内容，按字段 key 读取。"""

    def __init__(self, fields: Sequence[FormField] = (), raw: Mapping[str, Any] | None = None) -> None:
        self._fields = {item.key: item for item in fields}
        self._raw = dict(raw or {})

    @override
    def __repr__(self) -> str:
        return f"FieldValues({self.as_dict()!r})"

    def __getitem__(self, key: str) -> Any:
        return self._value(key)

    def as_dict(self) -> dict[str, Any]:
        """所有字段当前的值，没填的取默认值。"""
        return {key: self._value(key) for key in self._fields}

    def get(self, key: str, default: Any = None) -> Any:
        """按 key 取原始值，字段未定义时返回 `default`。"""
        if key not in self._fields:
            return default

        return self._value(key)

    def text(self, key: str) -> str:
        """读取文本字段的值。"""
        value = self._value(key)

        if value is None:
            return ""

        return value if isinstance(value, str) else str(value)

    def number(self, key: str) -> float:
        """读取数字字段的值，没填且没有默认值时按 0 处理。"""
        return float(self._number(key))

    def integer(self, key: str) -> int:
        """读取整数数字字段的值，没填且没有默认值时按 0 处理。"""
        return int(self._number(key))

    def boolean(self, key: str) -> bool:
        """读取开关字段的值。"""
        value = self._value(key)

        if isinstance(value, bool):
            return value

        if isinstance(value, str):
            return value.strip().lower() in _TRUE_WORDS

        return bool(value)

    def select(self, key: str) -> str:
        """读取下拉字段的值。"""
        item = self._field(key)

        if not isinstance(item, SelectField):
            raise TypeError(f"表单字段 {key} 不是下拉字段")

        value = self._value(key)
        selected = "" if value is None else str(value)

        if selected and item.options and selected not in item.options:
            choices = "、".join(item.options)
            raise ValueError(f"表单字段 {key} 的值不在可选项里：{selected!r}（可选：{choices}）")

        return selected

    def _field(self, key: str) -> FormField:
        item = self._fields.get(key)

        if item is None:
            raise KeyError(f"未定义的表单字段：{key}")

        return item

    def _value(self, key: str) -> Any:
        item = self._field(key)
        value = self._raw.get(key)

        return item.default if value is None else value

    def _number(self, key: str) -> float:
        value = self._value(key)

        if value is None or value == "":
            return 0.0

        try:
            return float(value)
        except (TypeError, ValueError) as error:
            raise ValueError(f"表单字段 {key} 需要数字：{value!r}") from error
