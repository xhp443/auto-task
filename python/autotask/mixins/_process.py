"""在独立子进程中执行回调。"""

from __future__ import annotations

import multiprocessing
from collections.abc import Callable
from multiprocessing.process import BaseProcess
from typing import override

import cloudpickle


class ProcessHandle:
    """后台子进程句柄，可以随时强制结束。"""

    def __init__(self, process: BaseProcess) -> None:
        self._process = process

    @override
    def __repr__(self) -> str:
        return f"<ProcessHandle pid={self.pid} alive={self.is_alive()}>"

    @property
    def pid(self) -> int | None:
        """子进程 ID。"""
        return self._process.pid

    def is_alive(self) -> bool:
        """子进程是否还在运行。"""
        return self._process.is_alive()

    def wait(self, time_out: float = 0) -> bool:
        """等待子进程结束，返回是否已结束；`time_out` 为 0 时一直等待。"""
        if self._process.pid is None:
            return True

        self._process.join(None if time_out <= 0 else max(time_out, 0.0))

        return not self._process.is_alive()

    def stop(self) -> None:
        """强制结束子进程，可重复调用。"""
        process = self._process

        if process.pid is None:
            return

        if process.is_alive():
            process.kill()

        process.join(5)


def spawn_process(target: Callable[[], object], *, name: str = "autotask-process") -> ProcessHandle:
    """在独立子进程中执行回调，返回可随时强制结束的句柄。

    子进程用 spawn 方式启动，回调（包括它引用的对象，比如 `self`）用 cloudpickle
    序列化后复制过去，因此回调里对本地状态的修改不会影响主进程。
    """
    if not callable(target):
        raise TypeError("target 必须是可调用对象")

    try:
        payload = cloudpickle.dumps(target)
    except Exception as error:
        raise RuntimeError(f"无法把回调复制到子进程：{error}") from error

    context = multiprocessing.get_context("spawn")
    # daemon 子进程会随主进程一起结束，避免停止任务后残留进程
    process = context.Process(target=_run_payload, args=(payload,), name=name, daemon=True)
    process.start()

    return ProcessHandle(process)


def _run_payload(payload: bytes) -> None:
    target: Callable[[], object] = cloudpickle.loads(payload)
    target()
