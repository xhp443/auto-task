//! 识别前端截取的图片里的文字，识别逻辑复用 Python 侧的 RapidOCR。

use std::io::Write;
use std::process::{Command, Stdio};

use serde::Deserialize;
use tauri::AppHandle;

#[derive(Deserialize)]
struct OcrOutput {
    #[serde(default)]
    lines: Vec<String>,
}

/// 识别 base64 PNG 里的文字，按识别顺序返回文本
#[tauri::command]
pub async fn ocr_image(app: AppHandle, image: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || recognize(&app, &image))
        .await
        .map_err(|error| error.to_string())?
}

fn recognize(app: &AppHandle, image: &str) -> Result<Vec<String>, String> {
    let env = crate::python_env::resolve(app)?;
    let settings = crate::settings::to_env(&crate::settings::load(app)?)?;
    let mut command = Command::new(&env.python);

    command
        .arg("-u")
        .arg("-m")
        .arg("autotask.cli.ocr")
        .current_dir(&env.root)
        .stdin(Stdio::piped())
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

    let mut child = command
        .spawn()
        .map_err(|error| format!("无法启动文字识别：{error}"))?;

    let payload = serde_json::json!({ "image": image }).to_string();

    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(payload.as_bytes())
            .map_err(|error| format!("无法发送待识别的图片：{error}"))?;
    }

    let output = child
        .wait_with_output()
        .map_err(|error| format!("文字识别失败：{error}"))?;

    if !output.status.success() {
        let message = String::from_utf8_lossy(&output.stderr);

        return Err(format!("文字识别失败：{}", message.trim()));
    }

    let parsed: OcrOutput = serde_json::from_slice(&output.stdout)
        .map_err(|error| format!("无法解析识别结果：{error}"))?;

    Ok(parsed.lines)
}
