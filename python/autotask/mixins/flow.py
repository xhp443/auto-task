"""日志、状态与流程控制能力。"""

import time
from collections.abc import Callable

from ._process import ProcessHandle, spawn_process
from .base import ScriptSupport
from .keyboard._keys import combo_pressed


class FlowMixin(ScriptSupport):
    """流程控制相关方法。"""

    def __init__(self) -> None:
        self.name = ""

    def sleep(self, seconds: float) -> None:
        """暂停一段时间，负数按 0 处理。"""
        time.sleep(max(seconds, 0))

    def wait_until(self, condition: Callable[[], bool], time_out: float = 10) -> bool:
        """轮询条件直到成立或超时，返回是否在超时前成立；`time_out` 为 0 时无限等待。"""
        deadline = None if time_out <= 0 else time.monotonic() + time_out

        while True:
            if condition():
                return True
            if deadline is not None and time.monotonic() >= deadline:
                return False
            time.sleep(0.05)

    def start_process(self, target: Callable[[], object], *, name: str = "autotask-process") -> ProcessHandle:
        """在独立子进程中后台执行回调，返回可以随时强制结束的句柄。

        回调和它引用到的对象（包括 `self`）会被复制到子进程，子进程里的操作和主脚本不共享状态；
        任务停止或脚本退出时子进程会一起结束。

        Args:
            target: 无参回调，在子进程里执行，例如 `lambda: self.combat.run()`。
            name: 子进程名称，仅用于调试。

        Returns:
            子进程句柄，调用 `stop()` 可以强制结束，`is_alive()` / `wait()` 可查看状态。
        """
        return spawn_process(target, name=name)

    def wait_key(self, key: str, *, time_out: float = 10, after_sleep: float = 0.1) -> bool:
        """轮询等待按键或组合键被按下，超时返回 False；`time_out` 为 0 时无限等待。"""
        deadline = None if time_out <= 0 else time.monotonic() + time_out

        while True:
            if combo_pressed(key):
                if after_sleep > 0:
                    time.sleep(after_sleep)
                return True
            if deadline is not None and time.monotonic() >= deadline:
                return False
            time.sleep(0.02)
