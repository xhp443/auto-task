"""脚本运行器。

由 Tauri 以 `python -m autotask.cli.runner <脚本路径>` 启动，工作目录就是脚本根目录。

职责：
1. 把脚本文件加载成模块
2. 找到固定类名的 `Task`
3. 实例化并调用 `run()`

加 `--describe` 时只输出脚本的标题、描述与表单字段（JSON），保存任务时用它读取元信息。
"""

import contextlib
import importlib.util
import io
import json
import sys
import traceback
from pathlib import Path
from types import ModuleType

import cloudpickle

from ..base import BaseScript
from ..fields import field_to_dict

TASK_CLASS_NAME = "Task"
MODULE_NAME = "autotask_user_script"
DESCRIBE_FLAG = "--describe"


def load_script(path: Path) -> ModuleType:
    """按文件路径加载脚本模块。"""
    spec = importlib.util.spec_from_file_location(MODULE_NAME, path)

    if spec is None or spec.loader is None:
        raise RuntimeError(f"无法加载脚本：{path}")

    module = importlib.util.module_from_spec(spec)

    # 先登记再执行，脚本里的 dataclass / pickle 等需要能取回模块
    sys.modules[MODULE_NAME] = module
    # 脚本模块是按路径动态加载的，子进程无法按名字重新 import，
    # 交给 cloudpickle 按值序列化，`start_process` 才能把脚本里定义的类和 lambda 复制到子进程
    cloudpickle.register_pickle_by_value(module)
    spec.loader.exec_module(module)

    return module


def resolve_task(module: ModuleType) -> BaseScript:
    """取出模块里的 `Task` 并实例化。"""
    task_class = getattr(module, TASK_CLASS_NAME, None)

    if task_class is None:
        raise RuntimeError(f"脚本缺少 {TASK_CLASS_NAME} 类")

    if not isinstance(task_class, type) or not issubclass(task_class, BaseScript):
        raise TypeError(f"{TASK_CLASS_NAME} 必须继承 BaseScript")

    return task_class()  # type: ignore


def describe(path: Path) -> dict[str, object]:
    """读取脚本的标题、描述与表单字段，丢弃脚本导入时写往 stdout 的内容。"""
    with contextlib.redirect_stdout(io.StringIO()):
        task = resolve_task(load_script(path))

    return {
        "description": task.description,
        "fields": [field_to_dict(item) for item in task.fields],
        "name": task.name,
    }


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    describe_only = bool(args) and args[0] == DESCRIBE_FLAG
    rest = args[1:] if describe_only else args

    if not rest:
        print("用法：python -m autotask.cli.runner [--describe] <脚本路径>", file=sys.stderr)
        return 2

    path = Path(rest[0]).resolve()

    if not path.is_file():
        print(f"脚本不存在：{path}", file=sys.stderr)
        return 2

    try:
        if describe_only:
            print(json.dumps(describe(path), ensure_ascii=False), flush=True)
            return 0

        task = resolve_task(load_script(path))
        task.logger.info(f"运行 {task.name}" + (f"（{task.description}）" if task.description else ""))
        task.run()
    except KeyboardInterrupt:
        print("[info] 已中断", file=sys.stderr, flush=True)
        return 130
    except SystemExit as error:
        return int(error.code or 0)
    except BaseException:  # noqa: BLE001 - 脚本里的任何异常都要打印出来
        traceback.print_exc()
        return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
