from typing import override

from autotask import BaseScript, WindowQuery


class Task(BaseScript):
    def __init__(self) -> None:
        super().__init__(
            "我的任务",
            "在这里描述任务用途",
            window=WindowQuery("Program Manager"),
        )

    @override
    def run(self) -> None:
        pass
