//! 测试绘制：选择 ONNX / 模板图片后，在屏幕上绘制匹配项。

use std::io::{BufRead, BufReader, Read};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

pub const EVENT_OUTPUT: &str = "draw://output";
pub const EVENT_EXIT: &str = "draw://exit";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OutputPayload {
    id: String,
    line: String,
    stream: &'static str,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ExitPayload {
    code: Option<i32>,
    id: String,
}

struct DrawProcess {
    child: Child,
    id: String,
}

impl Drop for DrawProcess {
    fn drop(&mut self) {
        if matches!(self.child.try_wait(), Ok(None)) {
            kill_tree(&mut self.child);
        }
    }
}

/// 当前绘制进程，同一时间只保留一个
#[derive(Default)]
pub struct DrawState(Arc<Mutex<Option<DrawProcess>>>);

/// 选择 ONNX 模型文件
#[tauri::command]
pub async fn draw_pick_onnx() -> Option<String> {
    tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("选择 ONNX 模型")
            .add_filter("ONNX 模型", &["onnx"])
            .pick_file()
            .map(|path| path.to_string_lossy().into_owned())
    })
    .await
    .ok()
    .flatten()
}

/// 选择模板图片，可多选
#[tauri::command]
pub async fn draw_pick_images() -> Vec<String> {
    tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("选择模板图片")
            .add_filter("图片", &["png", "jpg", "jpeg", "bmp", "webp"])
            .pick_files()
            .unwrap_or_default()
            .into_iter()
            .map(|path| path.to_string_lossy().into_owned())
            .collect()
    })
    .await
    .unwrap_or_default()
}

/// 启动绘制进程；如果已有绘制则先停止
#[tauri::command]
pub fn draw_start(
    app: AppHandle,
    state: State<'_, DrawState>,
    id: String,
    mode: String,
    paths: Vec<String>,
    pattern: Option<String>,
    target: Option<i64>,
    color: Option<Vec<u8>>,
    threshold: Option<f64>,
) -> Result<(), String> {
    if id.is_empty()
        || !id
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
    {
        return Err("运行 ID 格式不正确".into());
    }

    if mode != "color" && mode != "onnx" && mode != "template" && mode != "text" {
        return Err(format!("未知的绘制模式：{mode}"));
    }

    if mode == "text" {
        if pattern.as_deref().is_none_or(|value| value.is_empty()) {
            return Err("匹配文字不能为空".into());
        }
    } else if mode == "color" {
        if color.as_deref().is_none_or(|value| value.len() != 3) {
            return Err("颜色必须是 RGB 三个通道".into());
        }

        if threshold.is_some_and(|value| !(0.0..=1.0).contains(&value)) {
            return Err("颜色阈值必须在 0~1 之间".into());
        }
    } else {
        if paths.is_empty() {
            return Err("没有选择文件".into());
        }

        if let Some(missing) = paths.iter().find(|path| !Path::new(path).is_file()) {
            return Err(format!("文件不存在：{missing}"));
        }
    }

    {
        let mut guard = state.inner().0.lock().map_err(|error| error.to_string())?;
        guard.take();
    }

    let env = crate::python_env::resolve(&app)?;
    let root = env.root.clone();
    let settings = crate::settings::to_env(&crate::settings::load(&app)?)?;
    let mut command = Command::new(&env.python);

    command
        .arg("-u")
        .arg("-m")
        .arg("autotask.cli.draw")
        .arg("--mode")
        .arg(&mode);

    if let Some(pattern) = pattern.as_deref() {
        command.arg("--pattern").arg(pattern);
    }

    if let Some(color) = color.as_deref() {
        command
            .arg("--color")
            .arg(format!("{},{},{}", color[0], color[1], color[2]));
    }

    if let Some(threshold) = threshold {
        command.arg("--threshold").arg(threshold.to_string());
    }

    if let Some(target) = target {
        command.arg("--target").arg(target.to_string());
    }

    command
        .arg("--")
        .args(&paths)
        .current_dir(&root)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("PYTHONIOENCODING", "utf-8")
        .env("PYTHONUTF8", "1")
        .env(crate::settings::SETTINGS_ENV, settings);

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // 避免弹出控制台窗口
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }

    let mut child = command
        .spawn()
        .map_err(|error| format!("无法启动绘制进程：{error}"))?;
    let stdout = child.stdout.take().ok_or("无法获取绘制进程 stdout")?;
    let stderr = child.stderr.take().ok_or("无法获取绘制进程 stderr")?;

    {
        let mut guard = state.inner().0.lock().map_err(|error| error.to_string())?;
        *guard = Some(DrawProcess {
            child,
            id: id.clone(),
        });
    }

    forward(stdout, app.clone(), "stdout", id.clone());
    forward(stderr, app.clone(), "stderr", id.clone());
    watch_exit(app, Arc::clone(&state.inner().0), id);
    Ok(())
}

/// 停止当前绘制
#[tauri::command]
pub fn draw_stop(app: AppHandle, state: State<'_, DrawState>) -> Result<(), String> {
    let process = {
        let mut guard = state.inner().0.lock().map_err(|error| error.to_string())?;
        guard.take()
    };

    if let Some(mut process) = process {
        let id = process.id.clone();
        kill_tree(&mut process.child);
        let _ = app.emit(EVENT_EXIT, ExitPayload { code: None, id });
    }

    Ok(())
}

fn forward<R: Read + Send + 'static>(
    stream: R,
    app: AppHandle,
    stream_name: &'static str,
    id: String,
) {
    std::thread::spawn(move || {
        for line in BufReader::new(stream).lines().map_while(Result::ok) {
            let _ = app.emit(
                EVENT_OUTPUT,
                OutputPayload {
                    id: id.clone(),
                    line,
                    stream: stream_name,
                },
            );
        }
    });
}

fn watch_exit(app: AppHandle, state: Arc<Mutex<Option<DrawProcess>>>, id: String) {
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(Duration::from_millis(100));

            let outcome = {
                let mut guard = match state.lock() {
                    Ok(guard) => guard,
                    Err(_) => return,
                };

                let status = {
                    let Some(process) = guard.as_mut() else {
                        return;
                    };

                    if process.id != id {
                        return;
                    }

                    process.child.try_wait()
                };

                match status {
                    Ok(Some(status)) => {
                        guard.take();
                        Some(status.code())
                    }
                    Ok(None) => None,
                    Err(_) => {
                        guard.take();
                        Some(None)
                    }
                }
            };

            if let Some(code) = outcome {
                let _ = app.emit(EVENT_EXIT, ExitPayload { code, id });
                return;
            }
        }
    });
}

fn kill_tree(child: &mut Child) {
    let pid = child.id();

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    }

    #[cfg(unix)]
    {
        let _ = Command::new("kill")
            .args(["-KILL", &format!("-{pid}")])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }

    let _ = child.kill();
    let _ = child.wait();
}
