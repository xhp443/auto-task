# Auto Task

面向 Windows 的自动化脚本工具：在桌面端写 Python 脚本操作窗口 / 键鼠 / 截图识别，也可以录制键鼠操作回放并导出模板。

界面用 Next.js（静态导出）+ Tauri，脚本运行时用 Python。

<div>
    <img alt="settings" src="./screenshots/settings.png" width="48%" />
    <img alt="scripts" src="./screenshots/scripts.png" width="48%" />
</div>

## 环境要求

- Windows（截图、键鼠注入、窗口操作依赖 Win32 API）
- Node.js + pnpm
- Rust 工具链（`tauri` 开发 / 构建）
- Python 3.12+（推荐用 `uv` 管理）

## 开发

```bash
pnpm install          # 前端依赖
uv sync               # Python 运行时依赖

pnpm tauri:dev        # 启动桌面端（会自动起 next dev）
```

只调前端界面：`pnpm dev`，浏览器打开 <http://localhost:3000>（涉及 Tauri 命令的功能只能在桌面端用）。

## 构建

```bash
pnpm tauri:build      # 先准备 Python 运行时，再打包出 msi
```

`pnpm python:runtime` 会把 Python 解释器、`[project].dependencies` 里的依赖和 `python/autotask`、`python/defaults` 复制到 `src-tauri/py-runtime`，作为 Tauri 资源一起打包。

## 检查

```bash
pnpm typecheck        # tsc --noEmit
pnpm lint             # eslint --fix --max-warnings 0
pnpm format           # prettier + uv format

uv run ruff check python
uv run basedpyright

cd src-tauri && cargo fmt --check && cargo check && cargo test --lib
```

## 脚本示例

脚本文件里定义 `Task` 类并继承 `BaseScript`，`run()` 是入口：

```python
from typing import override

from autotask import BaseScript, Field, WindowQuery


class Task(BaseScript):
    def __init__(self) -> None:
        super().__init__(
            "我的任务",
            "任务说明",
            window=WindowQuery("记事本"),
            fields=(
                Field.text("account", "账号", placeholder="输入账号", required=True),
                Field.number("rounds", "循环次数", default=3, integer=True, min=1, max=99, unit="次"),
                Field.boolean("auto_battle", "自动战斗", default=True),
                Field.select("mode", "模式", options={"normal": "普通", "hard": "困难"}, default="normal"),
            ),
        )

    @override
    def run(self) -> None:
        account = self.values.text("account")
        for _ in range(self.values.integer("rounds")):
            if self.values.boolean("auto_battle"):
                self.click(0.5, 0.5)
            self.send_key(self.values.select("mode"))
        self.screenshot(r"D:\screenshots", "debug")
        self.logger.info(f"{account} 完成")
```

`fields` 定义的字段会在任务页展示成表单（支持 `text`、`number`、`boolean`、`select`），填写的内容按任务缓存在本地，运行任务时传给脚本；脚本里用 `self.values` 读取：`text(key)`、`number(key)`、`integer(key)`、`boolean(key)`、`select(key)`，没填的取字段默认值，也可以用 `self.values[key]` / `as_dict()` 取原始值。

常用能力（`python/autotask/mixins/`）：

- 截图：`grab()`、`screenshot(directory, name)`（保存为图片并写日志，目录须为绝对路径）
- 识别：`find_color`、`find_image`、`wait_text`、`find_yolo` 等，以及对应的 `wait_click_*`
- 键鼠：`click`、`mouse_down` / `mouse_up`、`move_to`、`swipe`、`scroll`、`send_key`、`key_down` / `key_up`、`input_text`
- 窗口：`find_window`、`find_windows`、`wait_window`
- 遮罩：`show_blur_mask` / `hide_blur_mask`
- 流程：`sleep`、`wait_until`、`wait_key`、`start_process`（在独立子进程执行回调，可随时 `stop()`）

交互方式（`post_message` 后台消息 / `send_input` 前台注入 / `lghub` 罗技驱动）与截图方式（`wgc` / `dxgi`）在设置页配置，会作为环境变量注入脚本进程，也可以用 `self.override_settings(...)` 临时覆盖。

## 键鼠录制

录制页流程：选窗口 → 开始录制 → 按快捷键开始 / 停止 → 编辑操作列表 → 导出 Python 模板或直接回放。

- 导出的模板用相对等待（`self.wait(delay_ms)`），改中间的等待时长不影响后面的时间；
- 录制与回放都会把画面保存为 `video.mp4`，统一放在 `%TEMP%/auto-task/` 下（每次录制 / 回放一个子目录）；临时目录在退出和下次启动时自动清理；
- 操作列表、窗口选择等存在本地存储里，刷新页面不会丢失；录制视频被清理后旧的录制结果会自动丢弃。
