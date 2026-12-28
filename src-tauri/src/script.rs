use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStderr, ChildStdout, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::python_env::{DEFAULTS_DIR, PythonEnv};

/// 脚本标准输出 / 错误输出
pub const EVENT_OUTPUT: &str = "script://output";
/// 脚本进程结束
pub const EVENT_EXIT: &str = "script://exit";
/// 注入给脚本进程的表单内容的环境变量名，值与 `python/autotask/fields.py` 一致
pub const VALUES_ENV: &str = "AUTOTASK_VALUES";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OutputPayload {
    line: String,
    run_id: String,
    stream: &'static str,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ExitPayload {
    /// `None` 表示被手动停止或拿不到退出码
    code: Option<i32>,
    run_id: String,
}

struct ScriptProcess {
    cleanup: Option<PathBuf>,
    child: Child,
}

impl Drop for ScriptProcess {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();

        if let Some(path) = self.cleanup.take() {
            let _ = std::fs::remove_file(path);
        }
    }
}

/// 运行中的脚本，按前端生成的运行 ID 区分，允许多个任务同时运行
#[derive(Default)]
pub struct ScriptState(Arc<Mutex<HashMap<String, ScriptProcess>>>);

/// 编辑器里正在编辑的脚本
///
/// 它必须是项目里的真实文件：语言服务器按文件路径匹配 `pyproject.toml` 的配置，
/// 只有这样才能解析 `autotask` 以及用户放在 `python/` 下的模块。
pub const SCRIPT_DIR: &str = "scripts";
pub const SCRIPT_FILE: &str = "default.py";
/// 新脚本的默认模板，相对于 `defaults/` 目录
const SCRIPT_TEMPLATE_FILE: &str = "script.py";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparedScript {
    pub content: String,
    pub path: String,
    pub title: Option<String>,
}

/// 新建任务：把脚本重置为模板并返回给编辑器
#[tauri::command]
pub fn script_new(app: AppHandle) -> Result<PreparedScript, String> {
    let env = crate::python_env::resolve(&app)?;
    let content = reset_script(&env.root)?;
    let path = script_path(&env.root);

    Ok(PreparedScript {
        content,
        path: path.to_string_lossy().to_string(),
        title: None,
    })
}

/// 把脚本重置为模板
///
/// 模板回写到脚本文件，并把模板内容返回给前端，方便直接覆盖编辑器缓冲区。
#[tauri::command]
pub fn script_reset(app: AppHandle) -> Result<String, String> {
    let env = crate::python_env::resolve(&app)?;

    reset_script(&env.root)
}

fn reset_script(root: &Path) -> Result<String, String> {
    let template = read_script_template(root)?;

    write_script(root, &template)?;

    Ok(template)
}

/// 脚本的标题、描述与表单字段
pub(crate) struct ScriptInfo {
    pub description: String,
    pub fields: Vec<serde_json::Value>,
    pub name: String,
}

/// 读取脚本里的标题、描述与表单字段
///
/// 它们都是 `Task.__init__` 里定义的，这里用 `autotask.cli.runner --describe` 取出来，
/// 不需要运行 `run()`。脚本的 `__init__` 也可能读设置，所以同样注入。
pub(crate) fn describe(
    app: &AppHandle,
    env: &PythonEnv,
    script: &Path,
) -> Result<ScriptInfo, String> {
    let settings = crate::settings::to_env(&crate::settings::load(app)?)?;
    let mut command = Command::new(&env.python);

    command
        .arg("-u")
        .arg("-m")
        .arg("autotask.cli.runner")
        .arg("--describe")
        .arg(script)
        .current_dir(&env.root)
        .stdin(Stdio::null())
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

    let output = command
        .output()
        .map_err(|error| format!("无法启动 Python: {error}"))?;

    if !output.status.success() {
        let message = String::from_utf8_lossy(&output.stderr);

        return Err(format!("无法读取脚本信息：{}", message.trim()));
    }

    #[derive(Deserialize)]
    struct Describe {
        #[serde(default)]
        description: String,
        #[serde(default)]
        fields: Vec<serde_json::Value>,
        #[serde(default)]
        name: String,
    }

    let info: Describe = serde_json::from_slice(&output.stdout)
        .map_err(|error| format!("无法解析脚本信息: {error}"))?;

    Ok(ScriptInfo {
        description: info.description,
        fields: info.fields,
        name: info.name,
    })
}

fn read_script_template(root: &Path) -> Result<String, String> {
    let path = root.join(DEFAULTS_DIR).join(SCRIPT_TEMPLATE_FILE);

    std::fs::read_to_string(&path)
        .map_err(|error| format!("无法读取脚本模板 {}: {error}", path.display()))
}

/// 运行编辑器里的脚本
///
/// `python/` 是脚本根目录，既是工作目录也是 `sys.path` 的起点，
/// 脚本因此可以直接 `import` 该目录下的模块。
#[tauri::command]
pub fn script_run(
    app: AppHandle,
    state: State<'_, ScriptState>,
    run_id: String,
    code: String,
) -> Result<(), String> {
    run_code(&app, state.inner(), run_id, Some(SCRIPT_FILE), &code, "{}")
}

/// 运行任务里保存的代码
///
/// 每个运行写进独立的文件，避免多个任务同时运行时互相覆盖。
/// `values` 是任务页表单填写的内容（JSON），经环境变量交给脚本。
pub(crate) fn run_task_code(
    app: &AppHandle,
    state: &ScriptState,
    run_id: String,
    code: &str,
    values: &str,
) -> Result<(), String> {
    run_code(app, state, run_id, None, code, values)
}

/// 把代码写进脚本目录并交给 Python 运行
fn run_code(
    app: &AppHandle,
    state: &ScriptState,
    run_id: String,
    file: Option<&str>,
    code: &str,
    values: &str,
) -> Result<(), String> {
    validate_run_id(&run_id)?;

    let env = crate::python_env::resolve(app)?;
    let root = env.root.clone();
    let settings = crate::settings::to_env(&crate::settings::load(app)?)?;

    if !root.is_dir() {
        return Err(format!("脚本根目录不存在：{}", root.display()));
    }

    let (file_name, is_task) = match file {
        Some(name) => (name.to_string(), false),
        None => (format!("task-{run_id}.py"), true),
    };
    let script = write_file(&root, &file_name, code)?;
    let cleanup = is_task.then(|| script.clone());

    start_process(
        app,
        state,
        run_id,
        "autotask.cli.runner",
        Some(&script),
        cleanup,
        &env,
        &settings,
        values,
    )
}

/// 运行 `templates/` 下的模板模块
pub(crate) fn run_template_file(
    app: &AppHandle,
    state: &ScriptState,
    run_id: String,
    script: &Path,
) -> Result<(), String> {
    validate_run_id(&run_id)?;

    let env = crate::python_env::resolve(app)?;
    let settings = crate::settings::to_env(&crate::settings::load(app)?)?;

    if !env.root.is_dir() {
        return Err(format!("脚本根目录不存在：{}", env.root.display()));
    }

    let stem = script
        .file_stem()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .ok_or_else(|| format!("模板文件名无效：{}", script.display()))?;
    let module = format!("{}.{stem}", crate::template::TEMPLATE_DIR);

    start_process(
        app, state, run_id, &module, None, None, &env, &settings, "{}",
    )
}

fn validate_run_id(run_id: &str) -> Result<(), String> {
    if run_id.is_empty()
        || !run_id
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
    {
        return Err("运行 ID 格式不正确".into());
    }

    Ok(())
}

fn start_process(
    app: &AppHandle,
    state: &ScriptState,
    run_id: String,
    module: &str,
    script: Option<&Path>,
    cleanup: Option<PathBuf>,
    env: &PythonEnv,
    settings: &str,
    values: &str,
) -> Result<(), String> {
    let mut guard = state.0.lock().map_err(|error| error.to_string())?;

    if guard.contains_key(&run_id) {
        return Err("该运行已经在进行中".into());
    }

    let (child, stdout, stderr) = match spawn_script(env, module, script, settings, values) {
        Ok(spawned) => spawned,
        Err(error) => {
            if let Some(path) = &cleanup {
                let _ = std::fs::remove_file(path);
            }

            return Err(error);
        }
    };

    guard.insert(run_id.clone(), ScriptProcess { cleanup, child });
    drop(guard);

    forward(stdout, app.clone(), "stdout", run_id.clone());
    forward(stderr, app.clone(), "stderr", run_id.clone());

    watch_exit(app.clone(), Arc::clone(&state.0), run_id);

    Ok(())
}

/// 停止指定的运行
#[tauri::command]
pub fn script_stop(
    app: AppHandle,
    state: State<'_, ScriptState>,
    run_id: String,
) -> Result<(), String> {
    stop_script(&app, &state.0, &run_id)
}

fn script_path(root: &Path) -> PathBuf {
    root.join(SCRIPT_DIR).join(SCRIPT_FILE)
}

/// 把编辑器内容写回脚本文件
///
/// 用固定文件名，traceback 的行号、`__file__` 都与编辑器里的文件一致。
pub(crate) fn write_script(root: &Path, code: &str) -> Result<PathBuf, String> {
    write_file(root, SCRIPT_FILE, code)
}

/// 把代码写进脚本目录下的指定文件
fn write_file(root: &Path, file: &str, code: &str) -> Result<PathBuf, String> {
    let path = root.join(SCRIPT_DIR).join(file);

    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("无法创建 {}: {error}", parent.display()))?;
    }

    std::fs::write(&path, code)
        .map_err(|error| format!("无法写入脚本 {}: {error}", path.display()))?;

    Ok(path)
}

fn spawn_script(
    env: &PythonEnv,
    module: &str,
    script: Option<&Path>,
    settings: &str,
    values: &str,
) -> Result<(Child, ChildStdout, ChildStderr), String> {
    let mut command = Command::new(&env.python);

    command.arg("-u").arg("-m").arg(module);

    if let Some(script) = script {
        command.arg(script);
    }

    command
        .current_dir(&env.root)
        // 不提供 stdin：脚本里调用 input() 会立即 EOF，而不是一直挂着
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        // 管道不是终端，固定 UTF-8，避免中文输出按系统代码页编码
        .env("PYTHONIOENCODING", "utf-8")
        .env("PYTHONUTF8", "1")
        // 全局设置（交互方式、截图方式）随进程注入，Python 侧不碰数据库
        .env(crate::settings::SETTINGS_ENV, settings)
        // 任务表单填写的内容，JSON 文本，Python 侧解析
        .env(VALUES_ENV, values);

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
        // 独立进程组，停止时可以整组结束
        command.process_group(0);
    }

    let mut child = command
        .spawn()
        .map_err(|error| format!("无法启动 Python: {error}"))?;
    let stdout = child.stdout.take().ok_or("无法获取脚本 stdout")?;
    let stderr = child.stderr.take().ok_or("无法获取脚本 stderr")?;

    Ok((child, stdout, stderr))
}

/// 按行把输出转发给前端
fn forward<R: Read + Send + 'static>(
    stream: R,
    app: AppHandle,
    name: &'static str,
    run_id: String,
) {
    std::thread::spawn(move || {
        for line in BufReader::new(stream).lines().map_while(Result::ok) {
            let _ = app.emit(
                EVENT_OUTPUT,
                OutputPayload {
                    line,
                    run_id: run_id.clone(),
                    stream: name,
                },
            );
        }
    });
}

/// 轮询子进程状态，退出后发出结束事件
fn watch_exit(app: AppHandle, slot: Arc<Mutex<HashMap<String, ScriptProcess>>>, run_id: String) {
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(Duration::from_millis(100));

            let code = {
                let mut guard = match slot.lock() {
                    Ok(guard) => guard,
                    Err(_) => return,
                };

                let outcome = match guard.get_mut(&run_id) {
                    Some(process) => process.child.try_wait(),
                    // 被 `script_stop` 取走了，结束事件由那边发出
                    None => return,
                };

                match outcome {
                    Ok(None) => continue,
                    Ok(Some(status)) => status.code(),
                    Err(_) => None,
                }
            };

            let exited = match slot.lock() {
                Ok(mut guard) => guard.remove(&run_id),
                Err(_) => return,
            };

            if exited.is_none() {
                return;
            }

            drop(exited);

            let _ = app.emit(
                EVENT_EXIT,
                ExitPayload {
                    code,
                    run_id: run_id.clone(),
                },
            );

            return;
        }
    });
}

fn stop_script(
    app: &AppHandle,
    slot: &Arc<Mutex<HashMap<String, ScriptProcess>>>,
    run_id: &str,
) -> Result<(), String> {
    let Some(mut process) = slot
        .lock()
        .map_err(|error| error.to_string())?
        .remove(run_id)
    else {
        return Ok(());
    };

    kill_tree(&mut process.child);

    let _ = app.emit(
        EVENT_EXIT,
        ExitPayload {
            code: None,
            run_id: run_id.to_string(),
        },
    );

    Ok(())
}

/// 结束整个进程树，脚本里再起的子进程也会一起退出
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

#[cfg(test)]
mod tests {
    use super::{SCRIPT_TEMPLATE_FILE, reset_script, script_path, write_script};
    use crate::python_env::DEFAULTS_DIR;

    fn temp_root(name: &str) -> std::path::PathBuf {
        let root =
            std::env::temp_dir().join(format!("autotask-script-{}-{name}", std::process::id()));

        let _ = std::fs::remove_dir_all(&root);

        root
    }

    fn write_template(root: &std::path::Path, content: &str) {
        let path = root.join(DEFAULTS_DIR).join(SCRIPT_TEMPLATE_FILE);

        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, content).unwrap();
    }

    #[test]
    fn resets_script_to_template() {
        let root = temp_root("reset");

        write_template(&root, "print('template')");
        write_script(&root, "print('edited')").unwrap();

        let content = reset_script(&root).expect("按模板重置脚本");

        assert_eq!(content, "print('template')");
        assert_eq!(
            std::fs::read_to_string(script_path(&root)).unwrap(),
            "print('template')"
        );

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn reports_missing_template() {
        let root = temp_root("missing");

        let error = reset_script(&root).err().expect("缺少模板应当报错");

        assert!(error.contains("脚本模板"), "unexpected error: {error}");

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn writes_script_to_scripts_script_py() {
        let root = temp_root("write");

        let written = write_script(&root, "print('hi')").expect("写入脚本");

        assert_eq!(written, script_path(&root));
        assert_eq!(written.file_name().unwrap(), "default.py");
        assert_eq!(std::fs::read_to_string(&written).unwrap(), "print('hi')");

        // 再次写入应该覆盖，而不是报错
        let again = write_script(&root, "print('bye')").expect("覆盖脚本");
        assert_eq!(std::fs::read_to_string(&again).unwrap(), "print('bye')");

        let _ = std::fs::remove_dir_all(&root);
    }
}
