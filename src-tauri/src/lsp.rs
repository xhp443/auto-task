use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStderr, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

/// 语言服务器输出的 JSON-RPC 消息
pub const EVENT_MESSAGE: &str = "lsp://message";
/// 语言服务器的 stderr 日志
///
/// 只是日志：ruff 启动时就会往 stderr 写 INFO/WARN，不能当成传输错误上报，
/// 否则客户端会以为连接出错并关掉服务器。
pub const EVENT_STDERR: &str = "lsp://stderr";
/// 语言服务器的传输错误
pub const EVENT_ERROR: &str = "lsp://error";
/// 语言服务器进程退出
pub const EVENT_CLOSE: &str = "lsp://close";

/// 事件载荷带上服务器名字，前端据此把消息分发给对应的客户端
#[derive(Clone, Serialize)]
struct LspPayload {
    server: String,
    message: String,
}

/// 定位项目根目录（含 `.venv` 的目录）
///
/// 开发时的当前目录是 `src-tauri`，因此同时检查当前目录与上级目录。
/// 安装后没有 `.venv`，返回 `None`，由 `python_env` 改用打包的运行时。
pub fn find_project_root() -> Option<PathBuf> {
    let cwd = std::env::current_dir().ok()?;
    let candidates: Vec<PathBuf> = std::iter::once(cwd.clone())
        .chain(cwd.parent().map(PathBuf::from))
        .collect();

    candidates
        .into_iter()
        .find(|candidate| candidate.join(".venv").is_dir())
}

#[tauri::command]
pub fn project_root(app: AppHandle) -> Result<String, String> {
    crate::python_env::resolve(&app).map(|env| env.root.to_string_lossy().to_string())
}

/// 语言服务器的工作区根目录：`pyproject.toml` 所在的目录
///
/// pyright 只读工作区根目录下的配置文件，不会向父目录回溯；脚本根目录是
/// `python/`，配置文件在它的上一级。工作区指错会导致 `[tool.basedpyright]`
/// 整段失效、退回 basedpyright 的默认检查档位。
#[tauri::command]
pub fn workspace_root(app: AppHandle) -> Result<String, String> {
    let env = crate::python_env::resolve(&app)?;
    let root = env.root.parent().unwrap_or(&env.root).to_path_buf();

    Ok(root.to_string_lossy().to_string())
}

/// `.venv` 内的可执行文件路径
pub fn venv_bin(root: &std::path::Path, name: &str) -> PathBuf {
    #[cfg(windows)]
    {
        root.join(".venv")
            .join("Scripts")
            .join(format!("{name}.exe"))
    }

    #[cfg(not(windows))]
    {
        root.join(".venv").join("bin").join(name)
    }
}

#[derive(Default)]
pub struct LspState(Mutex<HashMap<String, LspProcess>>);

struct LspProcess {
    child: Child,
    stdin: ChildStdin,
}

impl Drop for LspProcess {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// 启动语言服务器子进程
///
/// `server` 决定用哪个程序：`python` 是 basedpyright（补全、类型、语义高亮），
/// `ruff` 是 ruff 自带的 LSP（lint 诊断与修复），两者互补，和 VSCode 里一致。
#[tauri::command]
pub fn lsp_start(
    app: AppHandle,
    state: State<'_, LspState>,
    server: String,
    cwd: Option<String>,
) -> Result<(), String> {
    stop(&state, &server)?;

    let env = crate::python_env::resolve(&app)?;
    let (program, args) = env.langserver_command(&server)?;
    let cwd = cwd.or_else(|| Some(env.root.to_string_lossy().to_string()));

    let (child, stdin, stdout, stderr) = spawn_server(&program, &args, cwd.as_deref())?;

    let message_app = app.clone();
    let message_server = server.clone();
    std::thread::spawn(move || read_messages(stdout, message_app, message_server));

    let error_app = app.clone();
    let error_server = server.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            let _ = error_app.emit(
                EVENT_STDERR,
                LspPayload {
                    server: error_server.clone(),
                    message: line,
                },
            );
        }
    });

    let mut guard = state.0.lock().map_err(|error| error.to_string())?;
    guard.insert(server, LspProcess { child, stdin });

    Ok(())
}

/// 启动子进程并确认它没有立刻退出
fn spawn_server(
    program: &std::path::Path,
    args: &[String],
    cwd: Option<&str>,
) -> Result<(Child, ChildStdin, ChildStdout, ChildStderr), String> {
    let mut command = Command::new(program);
    command
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    if let Some(cwd) = cwd {
        command.current_dir(cwd);
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // 避免弹出控制台窗口
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let display = program.display();
    let mut child = command
        .spawn()
        .map_err(|error| format!("无法启动 {display}: {error}"))?;
    let stdin = child.stdin.take().ok_or("无法获取语言服务器 stdin")?;
    let stdout = child.stdout.take().ok_or("无法获取语言服务器 stdout")?;
    let mut stderr = child.stderr.take().ok_or("无法获取语言服务器 stderr")?;

    // 进程能启动不代表能工作：`python -m pylsp` 在未安装模块时也会成功 spawn 然后立刻退出。
    // 这里等一小会儿，把这类情况在返回前就暴露出来，前端才好继续尝试下一个候选命令。
    std::thread::sleep(std::time::Duration::from_millis(400));

    if let Some(status) = child.try_wait().map_err(|error| error.to_string())? {
        let mut detail = String::new();
        let _ = stderr.read_to_string(&mut detail);
        let detail = detail.trim();

        return Err(if detail.is_empty() {
            format!("{display} 启动后立即退出（{status}）")
        } else {
            format!("{display} 启动后立即退出（{status}）: {detail}")
        });
    }

    Ok((child, stdin, stdout, stderr))
}

/// 向语言服务器发送一条 JSON-RPC 消息
#[tauri::command]
pub fn lsp_send(state: State<'_, LspState>, server: String, message: String) -> Result<(), String> {
    let mut guard = state.0.lock().map_err(|error| error.to_string())?;
    let process = guard
        .get_mut(&server)
        .ok_or_else(|| format!("语言服务器 {server} 未启动"))?;
    let payload = format!("Content-Length: {}\r\n\r\n{}", message.len(), message);

    process
        .stdin
        .write_all(payload.as_bytes())
        .and_then(|()| process.stdin.flush())
        .map_err(|error| error.to_string())
}

/// 停止语言服务器
#[tauri::command]
pub fn lsp_stop(state: State<'_, LspState>, server: String) -> Result<(), String> {
    stop(&state, &server)
}

fn stop(state: &State<'_, LspState>, server: &str) -> Result<(), String> {
    let mut guard = state.0.lock().map_err(|error| error.to_string())?;
    // 取出去即触发 `LspProcess::drop`，结束子进程
    drop(guard.remove(server));
    Ok(())
}

/// 按 LSP 的 `Content-Length` 帧格式持续读取 stdout
fn read_messages<R: Read>(stream: R, app: AppHandle, server: String) {
    let mut reader = BufReader::new(stream);

    loop {
        let mut content_length: Option<usize> = None;

        loop {
            let mut line = String::new();

            match reader.read_line(&mut line) {
                Ok(0) | Err(_) => {
                    emit_close(&app, &server);
                    return;
                }
                Ok(_) => {}
            }

            let header = line.trim_end_matches(['\r', '\n']);

            if header.is_empty() {
                break;
            }

            if let Some(value) = header.strip_prefix("Content-Length:") {
                content_length = value.trim().parse().ok();
            }
        }

        let Some(length) = content_length else {
            continue;
        };

        let mut body = vec![0u8; length];

        if reader.read_exact(&mut body).is_err() {
            emit_close(&app, &server);
            return;
        }

        match String::from_utf8(body) {
            Ok(message) => {
                let payload = LspPayload {
                    server: server.clone(),
                    message,
                };

                if app.emit(EVENT_MESSAGE, payload).is_err() {
                    return;
                }
            }
            Err(_) => {
                let _ = app.emit(
                    EVENT_ERROR,
                    LspPayload {
                        server: server.clone(),
                        message: "语言服务器返回了非 UTF-8 消息".to_string(),
                    },
                );
            }
        }
    }
}

fn emit_close(app: &AppHandle, server: &str) {
    let _ = app.emit(
        EVENT_CLOSE,
        LspPayload {
            server: server.to_string(),
            message: "语言服务器已退出".to_string(),
        },
    );
}

#[cfg(test)]
mod tests {
    use super::spawn_server;

    #[test]
    fn reports_missing_program() {
        let error = spawn_server(
            std::path::Path::new("__definitely_not_a_real_binary__"),
            &[],
            None,
        )
        .err()
        .expect("缺失的程序应当返回错误");

        assert!(error.contains("无法启动"), "unexpected error: {error}");
    }

    #[test]
    #[cfg(windows)]
    fn reports_process_that_exits_immediately() {
        let args = vec!["/c".to_string(), "exit 3".to_string()];
        let error = spawn_server(std::path::Path::new("cmd"), &args, None)
            .err()
            .expect("立即退出的进程应当返回错误");

        assert!(
            error.contains("启动后立即退出"),
            "unexpected error: {error}"
        );
        assert!(error.contains('3'), "错误信息应包含退出码: {error}");
    }
}
