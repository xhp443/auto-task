//! 坐标 / 区域 / 颜色拾取的截图辅助：窗口枚举、按设置截图、录屏与全局快捷键停止录屏。

use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStderr, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use windows::Win32::Foundation::{
    CloseHandle, ERROR_ACCESS_DENIED, HINSTANCE, HWND, LPARAM, LRESULT, STILL_ACTIVE, WPARAM,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::{
    GetCurrentProcessId, GetCurrentThreadId, GetExitCodeProcess, OpenProcess,
    PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::HiDpi::{
    DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, SetProcessDpiAwarenessContext,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    HOT_KEY_MODIFIERS, MOD_ALT, MOD_CONTROL, MOD_SHIFT, MOD_WIN, RegisterHotKey, UnregisterHotKey,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, EnumWindows, GetForegroundWindow, GetMessageW,
    GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible,
    KBDLLHOOKSTRUCT, LLKHF_EXTENDED, LLKHF_INJECTED, LLMHF_INJECTED, MSG, MSLLHOOKSTRUCT,
    PM_NOREMOVE, PM_REMOVE, PeekMessageW, PostThreadMessageW, SetWindowsHookExW, TranslateMessage,
    UnhookWindowsHookEx, WH_KEYBOARD_LL, WH_MOUSE_LL, WM_APP, WM_HOTKEY, WM_KEYDOWN, WM_KEYUP,
    WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MBUTTONDOWN, WM_MBUTTONUP, WM_MOUSEWHEEL, WM_QUIT,
    WM_RBUTTONDOWN, WM_RBUTTONUP, WM_SYSKEYDOWN, WM_SYSKEYUP, WM_XBUTTONDOWN, WM_XBUTTONUP,
};
use windows::core::BOOL;

use crate::settings::CaptureMethod;
use crate::shortcut::{self, Modifier, Shortcut};

/// 按快捷键后实际开始录屏
pub const EVENT_STARTED: &str = "pick://recording-started";
/// 录屏完成，载荷为 `PickRecording`
pub const EVENT_RECORDED: &str = "pick://recorded";
/// 录屏被取消
pub const EVENT_CANCELLED: &str = "pick://cancelled";
/// 录屏出错
pub const EVENT_FAILED: &str = "pick://failed";
/// 按快捷键后实际开始键鼠录制
pub const EVENT_MACRO_STARTED: &str = "macro://started";
/// 键鼠录制完成
pub const EVENT_MACRO_RECORDED: &str = "macro://recorded";
/// 键鼠录制被取消
pub const EVENT_MACRO_CANCELLED: &str = "macro://cancelled";
/// 键鼠录制出错
pub const EVENT_MACRO_FAILED: &str = "macro://failed";
/// 按快捷键后实际开始回放
pub const EVENT_MACRO_PLAY_STARTED: &str = "macro://play-started";
/// 回放完成，载荷为 `MacroPlayResult`
pub const EVENT_MACRO_PLAYED: &str = "macro://played";
/// 回放被取消
pub const EVENT_MACRO_PLAY_CANCELLED: &str = "macro://play-cancelled";
/// 回放出错
pub const EVENT_MACRO_PLAY_FAILED: &str = "macro://play-failed";

const HOTKEY_ID: i32 = 0x434F;
/// 试注册用的 ID，和真正录屏时的不一样，避免互相干扰
const PROBE_ID: i32 = 0x4350;
const WM_RECORD_STOP: u32 = WM_APP + 1;

/// 正在录屏的那个线程，取消 / 停止时通过线程消息通知它
static WAITING: Mutex<Option<u32>> = Mutex::new(None);
/// 试注册快捷键时互斥，避免两次检测互相把对方当成占用者
static PROBING: Mutex<()> = Mutex::new(());
/// 同一时间只做一次截图，避免隐藏窗口和恢复窗口交叉
static CAPTURE_LOCK: Mutex<()> = Mutex::new(());
/// 启动录屏时互斥
static STARTING: Mutex<()> = Mutex::new(());
/// 最近一次录屏结果，供界面按需读取帧
static LAST_RECORDING: Mutex<Option<StoredRecording>> = Mutex::new(None);
/// 最近一次键鼠录制 / 回放生成的视频目录，下次开始时清掉
static LAST_MACRO_DIR: Mutex<Option<PathBuf>> = Mutex::new(None);
/// 正在录制的键鼠线程
static MACRO_THREAD: Mutex<Option<u32>> = Mutex::new(None);
/// 当前键鼠输入事件的收集器，低层钩子回调通过它写入事件
static MACRO_COLLECTOR: Mutex<Option<Arc<InputCollector>>> = Mutex::new(None);

/// 可选的截图窗口
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickWindow {
    pub handle: i64,
    pub title: String,
}

/// 一张截好的画面
#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickCapture {
    /// PNG 的 data URL
    pub image: String,
    pub width: i64,
    pub height: i64,
    /// 画面左上角在屏幕上的物理像素坐标
    pub origin_x: i64,
    pub origin_y: i64,
    /// 实际使用的截图方式
    pub method: String,
    pub hdr: bool,
}

/// 一段录屏的结果，第一帧随事件一起返回，其余帧按需读取
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickRecording {
    pub id: String,
    pub image: String,
    pub frame_count: usize,
    pub width: i64,
    pub height: i64,
    pub origin_x: i64,
    pub origin_y: i64,
    pub method: String,
    pub hdr: bool,
    pub interval_ms: u64,
}

#[derive(Clone)]
struct StoredRecording {
    id: String,
    dir: PathBuf,
    frame_count: usize,
    width: i64,
    height: i64,
    origin_x: i64,
    origin_y: i64,
    method: String,
    hdr: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecordingMeta {
    width: i64,
    height: i64,
    origin_x: i64,
    origin_y: i64,
    method: String,
    hdr: bool,
    #[serde(default)]
    interval_ms: u64,
}

struct RecordProcess {
    child: Child,
    stdout: BufReader<ChildStdout>,
    stderr: ChildStderr,
    stdin: Option<ChildStdin>,
    meta: RecordingMeta,
}

struct RecordConfig {
    app: AppHandle,
    shortcut: Shortcut,
    target: Option<i64>,
    dir: PathBuf,
    id: String,
    hide: bool,
    settings_env: String,
    interval_ms: u64,
    max_frames: usize,
}

struct RecordTask {
    app: AppHandle,
    process: RecordProcess,
    dir: PathBuf,
    id: String,
    hide: bool,
}

struct WindowCollector {
    pid: u32,
    windows: Vec<PickWindow>,
}

/// 保证坐标是物理像素；Tauri 已经设过时这里静默跳过
pub fn init() {
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    }
}

/// 列出可截图的顶层窗口（Z 序，跳过自己的窗口）
#[tauri::command]
pub fn pick_windows() -> Result<Vec<PickWindow>, String> {
    let mut collector = WindowCollector {
        pid: unsafe { GetCurrentProcessId() },
        windows: Vec::new(),
    };

    unsafe {
        EnumWindows(
            Some(collect_window),
            LPARAM(std::ptr::from_mut(&mut collector) as isize),
        )
    }
    .map_err(|error| format!("无法枚举窗口：{error}"))?;

    Ok(collector.windows)
}

unsafe extern "system" fn collect_window(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let collector = unsafe { &mut *(lparam.0 as *mut WindowCollector) };

    if !unsafe { IsWindowVisible(hwnd) }.as_bool() {
        return BOOL(1);
    }

    let mut pid = 0u32;
    unsafe {
        GetWindowThreadProcessId(hwnd, Some(std::ptr::from_mut(&mut pid)));
    }

    if pid == collector.pid {
        return BOOL(1);
    }

    let length = unsafe { GetWindowTextLengthW(hwnd) };

    if length <= 0 {
        return BOOL(1);
    }

    let mut buffer = vec![0u16; (length + 1) as usize];
    let copied = unsafe { GetWindowTextW(hwnd, &mut buffer) }.max(0) as usize;
    let title = String::from_utf16_lossy(&buffer[..copied]);

    if !title.trim().is_empty() {
        collector.windows.push(PickWindow {
            handle: hwnd.0 as usize as i64,
            title,
        });
    }

    BOOL(1)
}

/// 按设置里的截图方式抓一张画面；`target` 为空时抓主显示器整屏
#[tauri::command]
pub async fn pick_capture(app: AppHandle, target: Option<i64>) -> Result<PickCapture, String> {
    tauri::async_runtime::spawn_blocking(move || capture(&app, target))
        .await
        .map_err(|error| format!("截图任务失败：{error}"))?
}

/// 准备录屏：注册快捷键等待第一次按下开始，再次按下或调用 `pick_record_stop` 停止
#[tauri::command]
pub async fn pick_record_start(app: AppHandle, target: Option<i64>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || start_recording(&app, target))
        .await
        .map_err(|error| format!("录屏任务失败：{error}"))?
}

/// 请求停止当前录屏，结果通过事件返回
#[tauri::command]
pub fn pick_record_stop() -> Result<(), String> {
    let thread_id = {
        let waiting = WAITING
            .lock()
            .map_err(|_| "录屏状态已损坏，请重启应用".to_string())?;

        *waiting
    };

    let Some(thread_id) = thread_id else {
        return Ok(());
    };

    unsafe {
        PostThreadMessageW(thread_id, WM_RECORD_STOP, WPARAM(0), LPARAM(0))
            .map_err(|error| format!("无法停止录屏：{error}"))?;
    }

    Ok(())
}

/// 读取录屏中的某一帧
#[tauri::command]
pub async fn pick_record_frame(recording_id: String, index: usize) -> Result<PickCapture, String> {
    tauri::async_runtime::spawn_blocking(move || read_record_frame(&recording_id, index))
        .await
        .map_err(|error| format!("读取录屏帧任务失败：{error}"))?
}

fn read_record_frame(recording_id: &str, index: usize) -> Result<PickCapture, String> {
    let recording = {
        let last = LAST_RECORDING
            .lock()
            .map_err(|_| "录屏状态已损坏，请重启应用".to_string())?;

        last.as_ref()
            .filter(|recording| recording.id == recording_id)
            .cloned()
            .ok_or_else(|| "录屏结果已失效，请重新录屏".to_string())?
    };

    if index >= recording.frame_count {
        return Err("帧序号超出范围".into());
    }

    let bytes = std::fs::read(frame_file(&recording.dir, index))
        .map_err(|error| format!("无法读取录屏帧：{error}"))?;

    Ok(PickCapture {
        image: format!("data:image/png;base64,{}", base64_encode(&bytes)),
        width: recording.width,
        height: recording.height,
        origin_x: recording.origin_x,
        origin_y: recording.origin_y,
        method: recording.method,
        hdr: recording.hdr,
    })
}

/// 取消正在进行的录屏
#[tauri::command]
pub fn pick_cancel() -> Result<(), String> {
    let thread_id = {
        let mut waiting = WAITING
            .lock()
            .map_err(|_| "录屏状态已损坏，请重启应用".to_string())?;

        waiting.take()
    };

    if let Some(thread_id) = thread_id {
        unsafe {
            PostThreadMessageW(thread_id, WM_QUIT, WPARAM(0), LPARAM(0))
                .map_err(|error| format!("无法取消录屏：{error}"))?;
        }
    }

    Ok(())
}

fn start_recording(app: &AppHandle, target: Option<i64>) -> Result<String, String> {
    let _starting = STARTING
        .lock()
        .map_err(|_| "录屏状态已损坏，请重启应用".to_string())?;

    if WAITING
        .lock()
        .map(|waiting| waiting.is_some())
        .unwrap_or(false)
    {
        return Err("已经在等待开始录屏或正在录屏".into());
    }

    if MACRO_THREAD
        .lock()
        .map(|thread| thread.is_some())
        .unwrap_or(false)
    {
        return Err("正在录制键鼠，无法同时开始录屏".into());
    }

    let shortcut = configured(app)?;
    let label = shortcut.label.clone();
    let settings = crate::settings::load(app)?;
    let settings_env = crate::settings::to_env(&settings)?;

    let id = recording_id();
    let dir = temp_dir(&format!("record-{id}"));

    // 整屏和桌面复制都会把窗口本身拍进去，录屏前先把窗口藏起来
    let hide = target.is_none() || settings.capture_method == CaptureMethod::Dxgi;
    let (sender, receiver) = mpsc::channel();
    let config = RecordConfig {
        app: app.clone(),
        shortcut,
        target,
        dir: dir.clone(),
        id,
        hide,
        settings_env,
        interval_ms: 100,
        max_frames: 300,
    };

    if let Err(error) = thread::Builder::new()
        .name("screen-record".into())
        .spawn(move || record_runner(config, sender))
    {
        remove_temp_dir(&dir);
        return Err(format!("无法启动录屏线程：{error}"));
    }

    match receiver.recv() {
        Ok(Ok(_)) => Ok(label),
        Ok(Err(error)) => Err(error),
        Err(_) => {
            remove_temp_dir(&dir);

            if hide {
                restore_window(app);
            }

            Err("录屏线程未能启动".into())
        }
    }
}

/// 读设置里的快捷键；设置坏了不至于让整个功能不可用
fn configured(app: &AppHandle) -> Result<Shortcut, String> {
    let settings = crate::settings::load(app).map_err(|error| format!("无法读取设置：{error}"))?;

    shortcut::parse(&settings.pick_shortcut).map_err(|error| {
        format!(
            "设置里的「{0}」不是有效快捷键（{error}），请到设置页重新录制",
            settings.pick_shortcut
        )
    })
}

/// 试注册一次快捷键并立刻注销，用来在保存设置时就发现按键被占用
///
/// 已经注册着的快捷键再试会撞到自己，那种情况下直接放行，交给真正截屏时判断。
pub fn probe(shortcut: &Shortcut) -> Result<(), String> {
    if WAITING
        .lock()
        .map(|waiting| waiting.is_some())
        .unwrap_or(false)
    {
        return Ok(());
    }

    // 两次保存挨得很近时互斥一下，免得互相把对方当成占用者
    let _probe = PROBING
        .lock()
        .map_err(|_| "快捷键检测状态已损坏".to_string())?;

    let modifiers = modifiers_of(shortcut);

    unsafe {
        if let Err(error) = RegisterHotKey(None, PROBE_ID, modifiers, shortcut.vk) {
            return Err(format!(
                "快捷键 {} 无法注册（可能已被其它程序占用）：{error}",
                shortcut.label
            ));
        }

        let _ = UnregisterHotKey(None, PROBE_ID);
    }

    Ok(())
}

fn record_runner(config: RecordConfig, ready: mpsc::Sender<Result<u32, String>>) {
    let modifiers = modifiers_of(&config.shortcut);

    // 提前创建消息队列，保证取消消息可以投递到这条线程
    let mut init_message = MSG::default();
    unsafe {
        let _ = PeekMessageW(&mut init_message, None, 0, 0, PM_NOREMOVE);
    }

    if let Err(error) = unsafe { RegisterHotKey(None, HOTKEY_ID, modifiers, config.shortcut.vk) } {
        let _ = ready.send(Err(format!(
            "快捷键 {} 注册失败（可能被其它程序占用）：{error}",
            config.shortcut.label
        )));

        return;
    }

    let thread_id = unsafe { GetCurrentThreadId() };

    if let Ok(mut waiting) = WAITING.lock() {
        *waiting = Some(thread_id);
    }

    let _ = ready.send(Ok(thread_id));

    let mut message = MSG::default();
    let mut started = false;
    let mut cancelled = false;

    loop {
        let mut stop = false;

        unsafe {
            while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
                if message.message == WM_HOTKEY && message.wParam.0 == HOTKEY_ID as usize {
                    started = true;
                    stop = true;
                    break;
                }

                if message.message == WM_QUIT {
                    cancelled = true;
                    stop = true;
                    break;
                }
            }
        }

        if stop {
            break;
        }

        thread::sleep(Duration::from_millis(25));
    }

    if cancelled || !started {
        unsafe {
            let _ = UnregisterHotKey(None, HOTKEY_ID);
        }

        clear_waiting();
        let _ = config.app.emit(EVENT_CANCELLED, ());

        return;
    }

    clear_previous_recording();

    if let Err(error) = std::fs::create_dir_all(&config.dir) {
        unsafe {
            let _ = UnregisterHotKey(None, HOTKEY_ID);
        }

        clear_waiting();
        let _ = config
            .app
            .emit(EVENT_FAILED, format!("无法创建录屏目录：{error}"));

        return;
    }

    if config.hide {
        hide_window(&config.app);
    }

    let process = match start_record_process(
        &config.app,
        config.target,
        &config.dir,
        &config.settings_env,
        config.interval_ms,
        config.max_frames,
    ) {
        Ok(process) => process,
        Err(error) => {
            unsafe {
                let _ = UnregisterHotKey(None, HOTKEY_ID);
            }

            clear_waiting();

            if config.hide {
                restore_window(&config.app);
            }

            remove_temp_dir(&config.dir);
            let _ = config.app.emit(EVENT_FAILED, error);

            return;
        }
    };

    let _ = config.app.emit(EVENT_STARTED, ());

    let task = RecordTask {
        app: config.app,
        process,
        dir: config.dir,
        id: config.id,
        hide: config.hide,
    };

    record_controller(task);
}

fn record_controller(mut task: RecordTask) {
    let mut triggered = false;
    let mut cancelled = false;
    let mut message = MSG::default();

    loop {
        let mut stop = false;

        unsafe {
            while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
                if message.message == WM_RECORD_STOP
                    || (message.message == WM_HOTKEY && message.wParam.0 == HOTKEY_ID as usize)
                {
                    triggered = true;
                    stop = true;
                    break;
                }

                if message.message == WM_QUIT {
                    cancelled = true;
                    stop = true;
                    break;
                }
            }
        }

        if stop {
            break;
        }

        // 录屏进程自己结束（达到最大帧数或出错）时也直接收尾
        if let Ok(Some(_)) = task.process.child.try_wait() {
            triggered = true;
            break;
        }

        thread::sleep(Duration::from_millis(25));
    }

    // 快捷键只负责停止当前录屏；结束后立刻注销，避免重复触发
    unsafe {
        let _ = UnregisterHotKey(None, HOTKEY_ID);
    }

    clear_waiting();

    if cancelled {
        kill_child(&mut task.process.child);
        remove_temp_dir(&task.dir);

        if task.hide {
            restore_window(&task.app);
        }

        let _ = task.app.emit(EVENT_CANCELLED, ());

        return;
    }

    if triggered && let Some(mut stdin) = task.process.stdin.take() {
        let _ = stdin.write_all(b"stop\n");
        let _ = stdin.flush();
    }

    let mut remaining_output = String::new();
    let _ = task.process.stdout.read_to_string(&mut remaining_output);
    let status = task.process.child.wait();
    let error_text = read_stderr(&mut task.process.stderr);

    if task.hide {
        restore_window(&task.app);
    }

    let frame_count = count_frames(&task.dir);
    let outcome = match status {
        Ok(status) if status.success() && frame_count > 0 => {
            match std::fs::read(frame_file(&task.dir, 0)) {
                Ok(bytes) => {
                    let stored = StoredRecording {
                        id: task.id.clone(),
                        dir: task.dir.clone(),
                        frame_count,
                        width: task.process.meta.width,
                        height: task.process.meta.height,
                        origin_x: task.process.meta.origin_x,
                        origin_y: task.process.meta.origin_y,
                        method: task.process.meta.method.clone(),
                        hdr: task.process.meta.hdr,
                    };

                    if let Ok(mut last) = LAST_RECORDING.lock() {
                        *last = Some(stored);
                    }

                    Ok((
                        task.id.clone(),
                        format!("data:image/png;base64,{}", base64_encode(&bytes)),
                    ))
                }
                Err(error) => Err(format!("无法读取录屏帧：{error}")),
            }
        }
        Ok(status) => {
            let message = if !error_text.is_empty() {
                error_text
            } else if !status.success() {
                format!("录屏失败（{status}）")
            } else {
                "录屏没有捕获到画面".into()
            };

            Err(message)
        }
        Err(error) => Err(format!("等待录屏进程失败：{error}")),
    };

    match outcome {
        Ok((id, image)) => {
            let recording = PickRecording {
                id,
                image,
                frame_count,
                width: task.process.meta.width,
                height: task.process.meta.height,
                origin_x: task.process.meta.origin_x,
                origin_y: task.process.meta.origin_y,
                method: task.process.meta.method,
                hdr: task.process.meta.hdr,
                interval_ms: task.process.meta.interval_ms,
            };

            let _ = task.app.emit(EVENT_RECORDED, recording);
        }
        Err(error) => {
            remove_temp_dir(&task.dir);
            let _ = task.app.emit(EVENT_FAILED, error);
        }
    }
}

fn start_record_process(
    app: &AppHandle,
    target: Option<i64>,
    dir: &Path,
    settings_env: &str,
    interval_ms: u64,
    max_frames: usize,
) -> Result<RecordProcess, String> {
    let mut command = python_command(app, settings_env)?;

    command
        .arg("-u")
        .arg("-m")
        .arg("autotask.cli.picker")
        .arg("record")
        .arg("--output")
        .arg(dir)
        .arg("--interval-ms")
        .arg(interval_ms.max(1).to_string())
        .arg("--max-frames")
        .arg(max_frames.max(1).to_string());

    if let Some(hwnd) = target {
        command.arg("--target").arg(hwnd.to_string());
    }

    command.stdin(Stdio::piped());

    let mut child = command
        .spawn()
        .map_err(|error| format!("无法启动 Python：{error}"))?;

    let stdin = child.stdin.take();

    let Some(stdout) = child.stdout.take() else {
        kill_child(&mut child);
        return Err("无法获取录屏输出".into());
    };

    let mut stderr = match child.stderr.take() {
        Some(stderr) => stderr,
        None => {
            kill_child(&mut child);
            return Err("无法获取录屏错误输出".into());
        }
    };

    let mut reader = BufReader::new(stdout);
    let mut line = String::new();

    match reader.read_line(&mut line) {
        Ok(0) => {
            kill_child(&mut child);
            let message = read_stderr(&mut stderr);

            return Err(if message.is_empty() {
                "录屏启动失败".into()
            } else {
                message
            });
        }
        Ok(_) => {}
        Err(error) => {
            kill_child(&mut child);
            let message = read_stderr(&mut stderr);

            return Err(if message.is_empty() {
                format!("读取录屏状态失败：{error}")
            } else {
                message
            });
        }
    }

    let meta = match serde_json::from_str::<RecordingMeta>(line.trim()) {
        Ok(meta) => meta,
        Err(error) => {
            kill_child(&mut child);
            let message = read_stderr(&mut stderr);

            return Err(if message.is_empty() {
                format!("无法解析录屏信息：{error}")
            } else {
                message
            });
        }
    };

    Ok(RecordProcess {
        child,
        stdout: reader,
        stderr,
        stdin,
        meta,
    })
}

fn hide_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }

    thread::sleep(Duration::from_millis(150));
}

fn restore_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn kill_child(child: &mut Child) {
    let _ = child.kill();
    let _ = child.wait();
}

fn read_stderr(stderr: &mut ChildStderr) -> String {
    let mut text = String::new();
    let _ = stderr.read_to_string(&mut text);

    text.trim().to_string()
}

fn recording_id() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();

    format!("{}-{nanos}", std::process::id())
}

/// 临时录制文件的根目录，录制 / 回放的临时目录都放在它下面，避免散落在 `%TEMP%` 里
fn temp_root() -> PathBuf {
    std::env::temp_dir().join("auto-task")
}

fn temp_dir(name: &str) -> PathBuf {
    temp_root().join(name)
}

/// 删掉一个临时录制目录，根目录空了就一起删掉
fn remove_temp_dir(dir: &Path) {
    let _ = std::fs::remove_dir_all(dir);
    let _ = std::fs::remove_dir(temp_root());
}

fn clear_previous_recording() {
    if let Ok(mut last) = LAST_RECORDING.lock()
        && let Some(previous) = last.take()
    {
        remove_temp_dir(&previous.dir);
    }
}

fn frame_file(dir: &Path, index: usize) -> PathBuf {
    dir.join(format!("frame-{index:04}.png"))
}

fn count_frames(dir: &Path) -> usize {
    let mut count = 0;

    while frame_file(dir, count).is_file() {
        count += 1;
    }

    count
}

fn base64_encode(data: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

    let mut output = String::with_capacity(data.len().div_ceil(3) * 4);

    for chunk in data.chunks(3) {
        let first = chunk[0] as u32;
        let second = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let third = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let combined = (first << 16) | (second << 8) | third;

        output.push(TABLE[((combined >> 18) & 0x3F) as usize] as char);
        output.push(TABLE[((combined >> 12) & 0x3F) as usize] as char);
        output.push(if chunk.len() > 1 {
            TABLE[((combined >> 6) & 0x3F) as usize] as char
        } else {
            '='
        });
        output.push(if chunk.len() > 2 {
            TABLE[(combined & 0x3F) as usize] as char
        } else {
            '='
        });
    }

    output
}

fn clear_waiting() {
    if let Ok(mut waiting) = WAITING.lock() {
        *waiting = None;
    }
}

/// 解析出来的修饰键 → Win32 注册用的位标志
fn modifiers_of(shortcut: &Shortcut) -> HOT_KEY_MODIFIERS {
    let mut bits = 0;

    for modifier in &shortcut.modifiers {
        bits |= match modifier {
            Modifier::Ctrl => MOD_CONTROL.0,
            Modifier::Alt => MOD_ALT.0,
            Modifier::Shift => MOD_SHIFT.0,
            Modifier::Win => MOD_WIN.0,
        };
    }

    HOT_KEY_MODIFIERS(bits)
}

fn capture(app: &AppHandle, target: Option<i64>) -> Result<PickCapture, String> {
    let _capture = CAPTURE_LOCK
        .lock()
        .map_err(|_| "截图状态已损坏，请重启应用".to_string())?;

    let settings = crate::settings::load(app)?;
    let settings_env = crate::settings::to_env(&settings)?;
    // 整屏和桌面复制都会把窗口本身拍进去，截之前先把窗口藏起来
    let hide = target.is_none() || settings.capture_method == CaptureMethod::Dxgi;
    let window = app.get_webview_window("main");

    if hide {
        if let Some(window) = &window {
            let _ = window.hide();
        }

        thread::sleep(Duration::from_millis(150));
    }

    let result = run_python_capture(app, target, &settings_env);

    if hide {
        if let Some(window) = &window {
            let _ = window.show();
            let _ = window.set_focus();
        }
    }

    result
}

fn python_command(app: &AppHandle, settings_env: &str) -> Result<Command, String> {
    let env = crate::python_env::resolve(app)?;
    let mut command = Command::new(&env.python);

    command
        .current_dir(&env.root)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("PYTHONIOENCODING", "utf-8")
        .env("PYTHONUTF8", "1")
        .env(crate::settings::SETTINGS_ENV, settings_env);

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // 避免弹出控制台窗口
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    Ok(command)
}

fn run_python_capture(
    app: &AppHandle,
    target: Option<i64>,
    settings_env: &str,
) -> Result<PickCapture, String> {
    let mut command = python_command(app, settings_env)?;

    command
        .arg("-u")
        .arg("-m")
        .arg("autotask.cli.picker")
        .arg("capture")
        .stdin(Stdio::null());

    if let Some(hwnd) = target {
        command.arg("--target").arg(hwnd.to_string());
    }

    let output = command
        .output()
        .map_err(|error| format!("无法启动 Python：{error}"))?;

    if !output.status.success() {
        let message = String::from_utf8_lossy(&output.stderr);
        let message = message.trim();

        return Err(if message.is_empty() {
            format!("截图失败（{}）", output.status)
        } else {
            message.to_string()
        });
    }

    serde_json::from_slice::<PickCapture>(&output.stdout)
        .map_err(|error| format!("无法解析截图结果：{error}"))
}

/// 键鼠录制的启动信息
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroStartInfo {
    pub shortcut: String,
    pub interval_ms: u64,
    pub max_seconds: f64,
}

/// 录制到的单个键鼠事件
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroInputEvent {
    pub time_ms: u64,
    /// keyDown / keyUp / mouseDown / mouseUp / mouseMove / wheel
    pub kind: String,
    pub key: Option<String>,
    pub extended: bool,
    pub button: Option<String>,
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub wheel: Option<i32>,
}

/// 录制过程中生成的视频文件信息
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroVideo {
    /// 视频文件的绝对路径
    pub path: String,
    pub width: i64,
    pub height: i64,
    pub origin_x: i64,
    pub origin_y: i64,
    pub method: String,
    pub hdr: bool,
    pub fps: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VideoMeta {
    width: i64,
    height: i64,
    origin_x: i64,
    origin_y: i64,
    method: String,
    hdr: bool,
    fps: u32,
}

struct VideoProcess {
    child: Child,
    stdout: BufReader<ChildStdout>,
    stderr: ChildStderr,
    stdin: Option<ChildStdin>,
    meta: VideoMeta,
}

/// 一次键鼠录制结果
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroRecording {
    pub video: MacroVideo,
    pub events: Vec<MacroInputEvent>,
    pub duration_ms: u64,
}

/// 一次键鼠回放的结果，仅包含回放时录下的画面
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroPlayResult {
    pub video: MacroVideo,
    pub duration_ms: u64,
}

struct HookData {
    events: Vec<MacroInputEvent>,
}

struct InputCollector {
    start: Instant,
    data: Mutex<HookData>,
}

impl InputCollector {
    fn new() -> Self {
        Self {
            start: Instant::now(),
            data: Mutex::new(HookData { events: Vec::new() }),
        }
    }

    fn push(&self, mut event: MacroInputEvent) {
        let now = self.start.elapsed().as_millis() as u64;

        let Ok(mut data) = self.data.lock() else {
            return;
        };

        event.time_ms = now;
        data.events.push(event);
    }

    fn take(&self) -> Vec<MacroInputEvent> {
        self.data
            .lock()
            .map(|mut data| std::mem::take(&mut data.events))
            .unwrap_or_default()
    }
}

struct MacroConfig {
    app: AppHandle,
    shortcut: Shortcut,
    target: Option<i64>,
    dir: PathBuf,
    hide: bool,
    settings_env: String,
    fps: u32,
    max_seconds: u64,
}

/// 开始键鼠与画面录制，返回快捷键与采样信息
#[tauri::command]
pub async fn macro_start(app: AppHandle, target: Option<i64>) -> Result<MacroStartInfo, String> {
    tauri::async_runtime::spawn_blocking(move || start_macro(&app, target))
        .await
        .map_err(|error| format!("启动键鼠录制任务失败：{error}"))?
}

/// 请求停止键鼠录制，结果通过 `macro://recorded` 事件返回
#[tauri::command]
pub fn macro_stop() -> Result<(), String> {
    let thread_id = {
        let waiting = MACRO_THREAD
            .lock()
            .map_err(|_| "键鼠录制状态已损坏，请重启应用".to_string())?;

        *waiting
    };

    let Some(thread_id) = thread_id else {
        return Ok(());
    };

    unsafe {
        PostThreadMessageW(thread_id, WM_QUIT, WPARAM(0), LPARAM(0))
            .map_err(|error| format!("无法停止键鼠录制：{error}"))?;
    }

    Ok(())
}

fn start_macro(app: &AppHandle, target: Option<i64>) -> Result<MacroStartInfo, String> {
    let _starting = STARTING
        .lock()
        .map_err(|_| "录屏状态已损坏，请重启应用".to_string())?;

    if WAITING
        .lock()
        .map(|waiting| waiting.is_some())
        .unwrap_or(false)
    {
        return Err("正在录屏，无法同时开始键鼠录制".into());
    }

    if MACRO_THREAD
        .lock()
        .map(|thread| thread.is_some())
        .unwrap_or(false)
    {
        return Err("已经在录制键鼠".into());
    }

    let shortcut = configured(app)?;
    let settings = crate::settings::load(app)?;
    let settings_env = crate::settings::to_env(&settings)?;
    let id = recording_id();
    let dir = temp_dir(&format!("macro-{id}"));
    let hide = target.is_none() || settings.capture_method == CaptureMethod::Dxgi;
    let fps = 30;
    let max_seconds = 300;
    let (sender, receiver) = mpsc::channel();
    let config = MacroConfig {
        app: app.clone(),
        shortcut,
        target,
        dir: dir.clone(),
        hide,
        settings_env,
        fps,
        max_seconds,
    };

    if let Err(error) = thread::Builder::new()
        .name("macro-record".into())
        .spawn(move || macro_runner(config, sender))
    {
        remove_temp_dir(&dir);
        return Err(format!("无法启动键鼠录制线程：{error}"));
    }

    match receiver.recv() {
        Ok(Ok(info)) => Ok(info),
        Ok(Err(error)) => Err(error),
        Err(_) => {
            remove_temp_dir(&dir);

            if hide {
                restore_window(app);
            }

            Err("键鼠录制线程未能启动".into())
        }
    }
}

fn macro_runner(config: MacroConfig, ready: mpsc::Sender<Result<MacroStartInfo, String>>) {
    let mut init_message = MSG::default();
    unsafe {
        let _ = PeekMessageW(&mut init_message, None, 0, 0, PM_NOREMOVE);
    }

    let modifiers = modifiers_of(&config.shortcut);

    if let Err(error) = unsafe { RegisterHotKey(None, HOTKEY_ID, modifiers, config.shortcut.vk) } {
        let _ = ready.send(Err(format!(
            "快捷键 {} 注册失败（可能被其它程序占用）：{error}",
            config.shortcut.label
        )));
        return;
    }

    let thread_id = unsafe { GetCurrentThreadId() };

    if let Ok(mut waiting) = MACRO_THREAD.lock() {
        *waiting = Some(thread_id);
    }

    let info = MacroStartInfo {
        shortcut: config.shortcut.label.clone(),
        interval_ms: (1000 / config.fps.max(1)) as u64,
        max_seconds: config.max_seconds as f64,
    };

    if ready.send(Ok(info)).is_err() {
        unsafe {
            let _ = UnregisterHotKey(None, HOTKEY_ID);
        }
        clear_macro_thread();
        return;
    }

    // 先等待第一次快捷键，按下后才真正开始录制；这期间可以取消
    let mut message = MSG::default();
    let mut started = false;
    let mut cancelled = false;

    loop {
        unsafe {
            while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
                if message.message == WM_HOTKEY && message.wParam.0 == HOTKEY_ID as usize {
                    started = true;
                    break;
                }

                if message.message == WM_QUIT {
                    cancelled = true;
                    break;
                }
            }
        }

        if started || cancelled {
            break;
        }

        thread::sleep(Duration::from_millis(20));
    }

    if cancelled || !started {
        unsafe {
            let _ = UnregisterHotKey(None, HOTKEY_ID);
        }
        clear_macro_thread();
        let _ = config.app.emit(EVENT_MACRO_CANCELLED, ());
        return;
    }

    clear_previous_macro_dir();

    if let Err(error) = std::fs::create_dir_all(&config.dir) {
        unsafe {
            let _ = UnregisterHotKey(None, HOTKEY_ID);
        }
        clear_macro_thread();
        let _ = config
            .app
            .emit(EVENT_MACRO_FAILED, format!("无法创建录制目录：{error}"));
        return;
    }

    if config.hide {
        hide_window(&config.app);
    }

    let mut process = match start_video_process(
        &config.app,
        config.target,
        &config.dir,
        &config.settings_env,
        config.fps,
        config.max_seconds,
    ) {
        Ok(process) => process,
        Err(error) => {
            unsafe {
                let _ = UnregisterHotKey(None, HOTKEY_ID);
            }
            clear_macro_thread();
            if config.hide {
                restore_window(&config.app);
            }
            remove_temp_dir(&config.dir);
            let _ = config.app.emit(EVENT_MACRO_FAILED, error);
            return;
        }
    };

    let collector = Arc::new(InputCollector::new());

    if let Ok(mut slot) = MACRO_COLLECTOR.lock() {
        *slot = Some(Arc::clone(&collector));
    }

    let (hook_sender, hook_receiver) = mpsc::channel();
    let hook_handle = match thread::Builder::new()
        .name("macro-hooks".into())
        .spawn(move || input_hook_thread(hook_sender))
    {
        Ok(handle) => handle,
        Err(_) => {
            unsafe {
                let _ = UnregisterHotKey(None, HOTKEY_ID);
            }
            clear_macro_thread();
            if let Ok(mut slot) = MACRO_COLLECTOR.lock() {
                *slot = None;
            }
            let _ = stop_video_process(&mut process);
            if config.hide {
                restore_window(&config.app);
            }
            remove_temp_dir(&config.dir);
            let _ = config.app.emit(EVENT_MACRO_FAILED, "无法启动键鼠钩子线程");
            return;
        }
    };

    let hook_thread_id = match hook_receiver.recv() {
        Ok(Ok(thread_id)) => thread_id,
        Ok(Err(error)) => {
            unsafe {
                let _ = UnregisterHotKey(None, HOTKEY_ID);
            }
            clear_macro_thread();
            if let Ok(mut slot) = MACRO_COLLECTOR.lock() {
                *slot = None;
            }
            let _ = stop_video_process(&mut process);
            if config.hide {
                restore_window(&config.app);
            }
            remove_temp_dir(&config.dir);
            let _ = config.app.emit(EVENT_MACRO_FAILED, error);
            return;
        }
        Err(_) => {
            unsafe {
                let _ = UnregisterHotKey(None, HOTKEY_ID);
            }
            clear_macro_thread();
            if let Ok(mut slot) = MACRO_COLLECTOR.lock() {
                *slot = None;
            }
            let _ = stop_video_process(&mut process);
            if config.hide {
                restore_window(&config.app);
            }
            remove_temp_dir(&config.dir);
            let _ = config.app.emit(EVENT_MACRO_FAILED, "键鼠钩子线程未能启动");
            return;
        }
    };

    let _ = config.app.emit(EVENT_MACRO_STARTED, ());

    let mut stopped = false;

    loop {
        unsafe {
            while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
                if message.message == WM_QUIT
                    || (message.message == WM_HOTKEY && message.wParam.0 == HOTKEY_ID as usize)
                {
                    stopped = true;
                    break;
                }
            }
        }

        if stopped {
            break;
        }

        if let Ok(Some(_)) = process.child.try_wait() {
            break;
        }

        thread::sleep(Duration::from_millis(20));
    }

    stop_input_hook_thread(hook_thread_id, hook_handle);

    unsafe {
        let _ = UnregisterHotKey(None, HOTKEY_ID);
    }

    clear_macro_thread();

    if let Ok(mut slot) = MACRO_COLLECTOR.lock() {
        *slot = None;
    }

    let duration_ms = collector.start.elapsed().as_millis() as u64;
    let events = collector.take();
    let outcome = stop_video_process(&mut process);
    let video_path = config.dir.join("video.mp4");

    if config.hide {
        restore_window(&config.app);
    }

    match outcome {
        Ok((status, _error_text)) if status.success() && video_path.is_file() => {
            if let Ok(mut last) = LAST_MACRO_DIR.lock() {
                *last = Some(config.dir.clone());
            }

            allow_macro_video(&config.app, &video_path);

            let video = MacroVideo {
                path: video_path.to_string_lossy().to_string(),
                width: process.meta.width,
                height: process.meta.height,
                origin_x: process.meta.origin_x,
                origin_y: process.meta.origin_y,
                method: process.meta.method,
                hdr: process.meta.hdr,
                fps: process.meta.fps,
            };

            let _ = config.app.emit(
                EVENT_MACRO_RECORDED,
                MacroRecording {
                    video,
                    events,
                    duration_ms,
                },
            );
        }
        Ok((status, error_text)) => {
            let message = if !error_text.is_empty() {
                error_text
            } else if !status.success() {
                format!("画面录制失败（{status}）")
            } else {
                "没有捕获到画面".into()
            };

            remove_temp_dir(&config.dir);
            let _ = config.app.emit(EVENT_MACRO_FAILED, message);
        }
        Err(error) => {
            remove_temp_dir(&config.dir);
            let _ = config.app.emit(EVENT_MACRO_FAILED, error);
        }
    }
}

fn start_video_process(
    app: &AppHandle,
    target: Option<i64>,
    dir: &Path,
    settings_env: &str,
    fps: u32,
    max_seconds: u64,
) -> Result<VideoProcess, String> {
    let mut command = python_command(app, settings_env)?;

    command
        .arg("-u")
        .arg("-m")
        .arg("autotask.cli.picker")
        .arg("video")
        .arg("--output")
        .arg(dir)
        .arg("--fps")
        .arg(fps.max(1).to_string())
        .arg("--max-seconds")
        .arg(max_seconds.max(1).to_string())
        .stdin(Stdio::piped());

    if let Some(hwnd) = target {
        command.arg("--target").arg(hwnd.to_string());
    }

    let mut child = command
        .spawn()
        .map_err(|error| format!("无法启动 Python：{error}"))?;

    let stdin = child.stdin.take();

    let Some(stdout) = child.stdout.take() else {
        kill_child(&mut child);
        return Err("无法获取录制输出".into());
    };

    let mut stderr = match child.stderr.take() {
        Some(stderr) => stderr,
        None => {
            kill_child(&mut child);
            return Err("无法获取录制错误输出".into());
        }
    };

    let mut reader = BufReader::new(stdout);
    let mut line = String::new();

    match reader.read_line(&mut line) {
        Ok(0) => {
            kill_child(&mut child);
            let message = read_stderr(&mut stderr);

            return Err(if message.is_empty() {
                "录制启动失败".into()
            } else {
                message
            });
        }
        Ok(_) => {}
        Err(error) => {
            kill_child(&mut child);
            let message = read_stderr(&mut stderr);

            return Err(if message.is_empty() {
                format!("读取录制状态失败：{error}")
            } else {
                message
            });
        }
    }

    let meta = match serde_json::from_str::<VideoMeta>(line.trim()) {
        Ok(meta) => meta,
        Err(error) => {
            kill_child(&mut child);
            let message = read_stderr(&mut stderr);

            return Err(if message.is_empty() {
                format!("无法解析录制信息：{error}")
            } else {
                message
            });
        }
    };

    Ok(VideoProcess {
        child,
        stdout: reader,
        stderr,
        stdin,
        meta,
    })
}

fn stop_video_process(
    process: &mut VideoProcess,
) -> Result<(std::process::ExitStatus, String), String> {
    if let Some(mut stdin) = process.stdin.take() {
        let _ = stdin.write_all(b"stop\n");
        let _ = stdin.flush();
    }

    let mut remaining = String::new();
    let _ = process.stdout.read_to_string(&mut remaining);
    let status = process
        .child
        .wait()
        .map_err(|error| format!("等待录制进程失败：{error}"))?;
    let error_text = read_stderr(&mut process.stderr);

    Ok((status, error_text))
}

fn clear_previous_macro_dir() {
    if let Ok(mut last) = LAST_MACRO_DIR.lock()
        && let Some(previous) = last.take()
    {
        remove_temp_dir(&previous);
    }
}

/// 临时目录下各类录制目录的前缀，长前缀放前面
const TEMP_DIR_PREFIXES: [&str; 3] = ["macro-play-", "macro-", "record-"];
/// 旧版本直接放在 `%TEMP%` 根下的目录名前缀
const LEGACY_DIR_PREFIXES: [&str; 3] = [
    "auto-task-macro-play-",
    "auto-task-macro-",
    "auto-task-record-",
];

/// 启动时清理上次运行残留的临时录制目录：退出时没删掉的、崩溃留下的
pub fn clean_stale_temp_dirs() {
    remove_stale_temp_dirs(&temp_root(), &TEMP_DIR_PREFIXES);
    // 旧版本把录制目录直接放在 `%TEMP%` 下，顺便清掉
    remove_stale_temp_dirs(&std::env::temp_dir(), &LEGACY_DIR_PREFIXES);
    let _ = std::fs::remove_dir(temp_root());
}

fn remove_stale_temp_dirs(root: &Path, prefixes: &[&str]) {
    let Ok(entries) = std::fs::read_dir(root) else {
        return;
    };

    for entry in entries.flatten() {
        let path = entry.path();

        if !path.is_dir() {
            continue;
        }

        let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };

        let Some(rest) = prefixes.iter().find_map(|prefix| name.strip_prefix(prefix)) else {
            continue;
        };

        // 目录名以进程号开头，别的实例还在用（或刚启动）时跳过
        let pid = rest
            .split('-')
            .next()
            .and_then(|pid| pid.parse().ok())
            .unwrap_or_default();

        if process_alive(pid) {
            continue;
        }

        let _ = std::fs::remove_dir_all(&path);
    }
}

/// 退出时删掉当前会话生成的临时录制目录
pub fn cleanup_temp_dirs() {
    clear_previous_recording();
    clear_previous_macro_dir();
    let _ = std::fs::remove_dir(temp_root());
}

fn process_alive(pid: u32) -> bool {
    if pid == 0 {
        return false;
    }

    unsafe {
        let handle = match OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
            Ok(handle) => handle,
            // 进程存在但没权限打开，保守认为还在运行
            Err(error) => return (error.code().0 as u32) & 0xFFFF == ERROR_ACCESS_DENIED.0,
        };

        let mut code = 0u32;
        let result = GetExitCodeProcess(handle, std::ptr::from_mut(&mut code));
        let _ = CloseHandle(handle);

        result.is_ok() && code == STILL_ACTIVE.0 as u32
    }
}

/// 把录制好的视频加进 asset 协议白名单，界面才能用 `convertFileSrc` 播放
fn allow_macro_video(app: &AppHandle, path: &Path) {
    if let Err(error) = app.asset_protocol_scope().allow_file(path) {
        log::warn!("无法放行录制视频 {}：{error}", path.display());
    }
}

struct MacroPlayConfig {
    app: AppHandle,
    shortcut: Shortcut,
    target: Option<i64>,
    dir: PathBuf,
    hide: bool,
    settings_env: String,
    fps: u32,
    max_seconds: u64,
    events: String,
}

struct PlayProcess {
    child: Child,
    stdin: Option<ChildStdin>,
    stderr: ChildStderr,
}

/// 开始键鼠回放并同时录制画面，返回快捷键与采样信息
#[tauri::command]
pub async fn macro_play_start(
    app: AppHandle,
    target: Option<i64>,
    events: String,
) -> Result<MacroStartInfo, String> {
    tauri::async_runtime::spawn_blocking(move || start_macro_play(&app, target, events))
        .await
        .map_err(|error| format!("启动键鼠回放任务失败：{error}"))?
}

/// 请求停止键鼠回放，结果通过 `macro://played` 事件返回
#[tauri::command]
pub fn macro_play_stop() -> Result<(), String> {
    let thread_id = {
        let waiting = MACRO_THREAD
            .lock()
            .map_err(|_| "键鼠回放状态已损坏，请重启应用".to_string())?;

        *waiting
    };

    let Some(thread_id) = thread_id else {
        return Ok(());
    };

    unsafe {
        PostThreadMessageW(thread_id, WM_QUIT, WPARAM(0), LPARAM(0))
            .map_err(|error| format!("无法停止键鼠回放：{error}"))?;
    }

    Ok(())
}

fn start_macro_play(
    app: &AppHandle,
    target: Option<i64>,
    events: String,
) -> Result<MacroStartInfo, String> {
    let _starting = STARTING
        .lock()
        .map_err(|_| "录屏状态已损坏，请重启应用".to_string())?;

    if WAITING
        .lock()
        .map(|waiting| waiting.is_some())
        .unwrap_or(false)
    {
        return Err("正在录屏，无法同时回放键鼠操作".into());
    }

    if MACRO_THREAD
        .lock()
        .map(|thread| thread.is_some())
        .unwrap_or(false)
    {
        return Err("已经有正在进行的键鼠录制或回放".into());
    }

    if events.trim().is_empty() {
        return Err("没有可回放的键鼠操作".into());
    }

    let shortcut = configured(app)?;
    let settings = crate::settings::load(app)?;
    let settings_env = crate::settings::to_env(&settings)?;
    let id = recording_id();
    let dir = temp_dir(&format!("macro-play-{id}"));
    let hide = target.is_none() || settings.capture_method == CaptureMethod::Dxgi;
    let fps = 30;
    let max_seconds = 300;
    let (sender, receiver) = mpsc::channel();
    let config = MacroPlayConfig {
        app: app.clone(),
        shortcut,
        target,
        dir: dir.clone(),
        hide,
        settings_env,
        fps,
        max_seconds,
        events,
    };

    if let Err(error) = thread::Builder::new()
        .name("macro-play".into())
        .spawn(move || macro_play_runner(config, sender))
    {
        remove_temp_dir(&dir);
        return Err(format!("无法启动键鼠回放线程：{error}"));
    }

    match receiver.recv() {
        Ok(Ok(info)) => Ok(info),
        Ok(Err(error)) => Err(error),
        Err(_) => {
            remove_temp_dir(&dir);

            if hide {
                restore_window(app);
            }

            Err("键鼠回放线程未能启动".into())
        }
    }
}

fn macro_play_runner(config: MacroPlayConfig, ready: mpsc::Sender<Result<MacroStartInfo, String>>) {
    let mut init_message = MSG::default();
    unsafe {
        let _ = PeekMessageW(&mut init_message, None, 0, 0, PM_NOREMOVE);
    }

    let modifiers = modifiers_of(&config.shortcut);

    if let Err(error) = unsafe { RegisterHotKey(None, HOTKEY_ID, modifiers, config.shortcut.vk) } {
        let _ = ready.send(Err(format!(
            "快捷键 {} 注册失败（可能被其它程序占用）：{error}",
            config.shortcut.label
        )));
        return;
    }

    let thread_id = unsafe { GetCurrentThreadId() };

    if let Ok(mut waiting) = MACRO_THREAD.lock() {
        *waiting = Some(thread_id);
    }

    let info = MacroStartInfo {
        shortcut: config.shortcut.label.clone(),
        interval_ms: (1000 / config.fps.max(1)) as u64,
        max_seconds: 0.0,
    };

    if ready.send(Ok(info)).is_err() {
        unsafe {
            let _ = UnregisterHotKey(None, HOTKEY_ID);
        }
        clear_macro_thread();
        return;
    }

    // 先等待第一次快捷键，按下后才真正开始回放
    let mut message = MSG::default();
    let mut started = false;
    let mut cancelled = false;

    loop {
        unsafe {
            while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
                if message.message == WM_HOTKEY && message.wParam.0 == HOTKEY_ID as usize {
                    started = true;
                    break;
                }

                if message.message == WM_QUIT {
                    cancelled = true;
                    break;
                }
            }
        }

        if started || cancelled {
            break;
        }

        thread::sleep(Duration::from_millis(20));
    }

    if cancelled || !started {
        unsafe {
            let _ = UnregisterHotKey(None, HOTKEY_ID);
        }
        clear_macro_thread();
        let _ = config.app.emit(EVENT_MACRO_PLAY_CANCELLED, ());
        return;
    }

    clear_previous_macro_dir();

    if let Err(error) = std::fs::create_dir_all(&config.dir) {
        unsafe {
            let _ = UnregisterHotKey(None, HOTKEY_ID);
        }
        clear_macro_thread();
        let _ = config.app.emit(
            EVENT_MACRO_PLAY_FAILED,
            format!("无法创建回放目录：{error}"),
        );
        return;
    }

    if config.hide {
        hide_window(&config.app);
    }

    let mut process = match start_video_process(
        &config.app,
        config.target,
        &config.dir,
        &config.settings_env,
        config.fps,
        config.max_seconds,
    ) {
        Ok(process) => process,
        Err(error) => {
            unsafe {
                let _ = UnregisterHotKey(None, HOTKEY_ID);
            }
            clear_macro_thread();

            if config.hide {
                restore_window(&config.app);
            }

            remove_temp_dir(&config.dir);
            let _ = config.app.emit(EVENT_MACRO_PLAY_FAILED, error);
            return;
        }
    };

    let events_path = config.dir.join("events.json");

    let spawn_result: Result<PlayProcess, String> =
        if let Err(error) = std::fs::write(&events_path, &config.events) {
            Err(format!("无法保存回放操作：{error}"))
        } else if let Some(target) = config.target.or_else(foreground_window) {
            spawn_play_process(
                &config.app,
                target,
                &events_path,
                &process.meta,
                &config.settings_env,
            )
        } else {
            Err("回放需要目标窗口，请选择要录制的窗口".into())
        };

    let mut play = match spawn_result {
        Ok(play) => play,
        Err(error) => {
            unsafe {
                let _ = UnregisterHotKey(None, HOTKEY_ID);
            }
            clear_macro_thread();
            let _ = stop_video_process(&mut process);

            if config.hide {
                restore_window(&config.app);
            }

            remove_temp_dir(&config.dir);
            let _ = config.app.emit(EVENT_MACRO_PLAY_FAILED, error);
            return;
        }
    };

    let started_at = Instant::now();
    let _ = config.app.emit(EVENT_MACRO_PLAY_STARTED, ());

    loop {
        let mut stop = false;

        unsafe {
            while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
                if message.message == WM_QUIT
                    || (message.message == WM_HOTKEY && message.wParam.0 == HOTKEY_ID as usize)
                {
                    stop = true;
                    break;
                }
            }
        }

        if stop {
            break;
        }

        // 快捷键、手动停止或回放进程自己结束都收尾
        if let Ok(Some(_)) = play.child.try_wait() {
            break;
        }

        thread::sleep(Duration::from_millis(20));
    }

    unsafe {
        let _ = UnregisterHotKey(None, HOTKEY_ID);
    }

    clear_macro_thread();

    let duration_ms = started_at.elapsed().as_millis() as u64;
    let play_status = stop_play_process(&mut play);
    let play_error = read_stderr(&mut play.stderr);
    let outcome = stop_video_process(&mut process);
    let video_path = config.dir.join("video.mp4");

    if config.hide {
        restore_window(&config.app);
    }

    match (play_status, outcome) {
        (Ok(status), Ok((record_status, _record_error)))
            if status.success() && record_status.success() && video_path.is_file() =>
        {
            if let Ok(mut last) = LAST_MACRO_DIR.lock() {
                *last = Some(config.dir.clone());
            }

            allow_macro_video(&config.app, &video_path);

            let video = MacroVideo {
                path: video_path.to_string_lossy().to_string(),
                width: process.meta.width,
                height: process.meta.height,
                origin_x: process.meta.origin_x,
                origin_y: process.meta.origin_y,
                method: process.meta.method,
                hdr: process.meta.hdr,
                fps: process.meta.fps,
            };

            let _ = config
                .app
                .emit(EVENT_MACRO_PLAYED, MacroPlayResult { video, duration_ms });
        }
        (Ok(status), _) if !status.success() => {
            let message = if play_error.is_empty() {
                format!("键鼠回放失败（{status}）")
            } else {
                play_error
            };

            remove_temp_dir(&config.dir);
            let _ = config.app.emit(EVENT_MACRO_PLAY_FAILED, message);
        }
        (Err(error), _) => {
            remove_temp_dir(&config.dir);
            let _ = config.app.emit(EVENT_MACRO_PLAY_FAILED, error);
        }
        (_, Ok((record_status, record_error))) => {
            let message = if !record_error.is_empty() {
                record_error
            } else if !record_status.success() {
                format!("画面录制失败（{record_status}）")
            } else {
                "没有捕获到画面".into()
            };

            remove_temp_dir(&config.dir);
            let _ = config.app.emit(EVENT_MACRO_PLAY_FAILED, message);
        }
        (_, Err(error)) => {
            remove_temp_dir(&config.dir);
            let _ = config.app.emit(EVENT_MACRO_PLAY_FAILED, error);
        }
    }
}

fn spawn_play_process(
    app: &AppHandle,
    target: i64,
    events: &Path,
    meta: &VideoMeta,
    settings_env: &str,
) -> Result<PlayProcess, String> {
    let mut command = python_command(app, settings_env)?;

    command
        .arg("-u")
        .arg("-m")
        .arg("autotask.cli.macro")
        .arg("play")
        .arg("--events")
        .arg(events)
        .arg("--target")
        .arg(target.to_string())
        .arg("--origin-x")
        .arg(meta.origin_x.to_string())
        .arg("--origin-y")
        .arg(meta.origin_y.to_string())
        .arg("--width")
        .arg(meta.width.to_string())
        .arg("--height")
        .arg(meta.height.to_string())
        .stdin(Stdio::piped());

    let mut child = command
        .spawn()
        .map_err(|error| format!("无法启动键鼠回放进程：{error}"))?;

    let stdin = child.stdin.take();

    let Some(stderr) = child.stderr.take() else {
        kill_child(&mut child);
        return Err("无法获取键鼠回放错误输出".into());
    };

    Ok(PlayProcess {
        child,
        stdin,
        stderr,
    })
}

fn stop_play_process(process: &mut PlayProcess) -> Result<std::process::ExitStatus, String> {
    if let Some(mut stdin) = process.stdin.take() {
        let _ = stdin.write_all(b"stop\n");
        let _ = stdin.flush();
    }

    process
        .child
        .wait()
        .map_err(|error| format!("等待键鼠回放进程失败：{error}"))
}

fn foreground_window() -> Option<i64> {
    let hwnd = unsafe { GetForegroundWindow() };

    if hwnd.0.is_null() {
        None
    } else {
        Some(hwnd.0 as usize as i64)
    }
}

fn clear_macro_thread() {
    if let Ok(mut thread) = MACRO_THREAD.lock() {
        *thread = None;
    }
}

fn own_foreground() -> bool {
    let hwnd = unsafe { GetForegroundWindow() };

    if hwnd.0.is_null() {
        return false;
    }

    let mut pid = 0u32;
    unsafe {
        GetWindowThreadProcessId(hwnd, Some(std::ptr::from_mut(&mut pid)));
    }

    pid == unsafe { GetCurrentProcessId() }
}

/// 键鼠低级钩子要独占一个带阻塞消息循环的线程，放在轮询等待的线程里会拖慢系统键鼠输入
fn input_hook_thread(ready: mpsc::Sender<Result<u32, String>>) {
    let mut init_message = MSG::default();
    unsafe {
        let _ = PeekMessageW(&mut init_message, None, 0, 0, PM_NOREMOVE);
    }

    let thread_id = unsafe { GetCurrentThreadId() };
    let module = unsafe { GetModuleHandleW(None) }
        .ok()
        .map(|module| HINSTANCE(module.0));
    let keyboard = unsafe { SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_hook), module, 0) };
    let mouse = unsafe { SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_hook), module, 0) };

    let (keyboard, mouse) = match (keyboard, mouse) {
        (Ok(keyboard), Ok(mouse)) => (keyboard, mouse),
        (keyboard, mouse) => {
            if let Ok(hook) = keyboard {
                unsafe {
                    let _ = UnhookWindowsHookEx(hook);
                }
            }
            if let Ok(hook) = mouse {
                unsafe {
                    let _ = UnhookWindowsHookEx(hook);
                }
            }
            let _ = ready.send(Err("无法安装键鼠全局钩子".into()));
            return;
        }
    };

    if ready.send(Ok(thread_id)).is_err() {
        unsafe {
            let _ = UnhookWindowsHookEx(keyboard);
            let _ = UnhookWindowsHookEx(mouse);
        }
        return;
    }

    let mut message = MSG::default();
    unsafe {
        while GetMessageW(&mut message, None, 0, 0).0 > 0 {
            let _ = TranslateMessage(&message);
            DispatchMessageW(&message);
        }
        let _ = UnhookWindowsHookEx(keyboard);
        let _ = UnhookWindowsHookEx(mouse);
    }
}

fn stop_input_hook_thread(thread_id: u32, handle: thread::JoinHandle<()>) {
    unsafe {
        let _ = PostThreadMessageW(thread_id, WM_QUIT, WPARAM(0), LPARAM(0));
    }
    let _ = handle.join();
}

fn push_macro_event(event: MacroInputEvent) {
    let collector = MACRO_COLLECTOR.lock().ok().and_then(|slot| slot.clone());

    if let Some(collector) = collector {
        collector.push(event);
    }
}

unsafe extern "system" fn keyboard_hook(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code >= 0 && !own_foreground() {
        let data = unsafe { &*(lparam.0 as *const KBDLLHOOKSTRUCT) };
        let flags = data.flags.0;

        if flags & LLKHF_INJECTED.0 == 0 {
            let kind = match wparam.0 as u32 {
                c if c == WM_KEYDOWN || c == WM_SYSKEYDOWN => Some("keyDown"),
                c if c == WM_KEYUP || c == WM_SYSKEYUP => Some("keyUp"),
                _ => None,
            };

            if let Some(kind) = kind {
                let extended = flags & LLKHF_EXTENDED.0 != 0;
                push_macro_event(MacroInputEvent {
                    time_ms: 0,
                    kind: kind.into(),
                    key: Some(key_name(data.vkCode, extended)),
                    extended,
                    button: None,
                    x: None,
                    y: None,
                    wheel: None,
                });
            }
        }
    }

    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}

unsafe extern "system" fn mouse_hook(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code >= 0 && !own_foreground() {
        let data = unsafe { &*(lparam.0 as *const MSLLHOOKSTRUCT) };

        if data.flags & LLMHF_INJECTED == 0 {
            let message = wparam.0 as u32;
            let x = data.pt.x;
            let y = data.pt.y;
            let button = match message {
                m if m == WM_LBUTTONDOWN || m == WM_LBUTTONUP => Some("left"),
                m if m == WM_RBUTTONDOWN || m == WM_RBUTTONUP => Some("right"),
                m if m == WM_MBUTTONDOWN || m == WM_MBUTTONUP => Some("middle"),
                m if m == WM_XBUTTONDOWN || m == WM_XBUTTONUP => {
                    if (data.mouseData >> 16) & 0xFFFF == 1 {
                        Some("x1")
                    } else {
                        Some("x2")
                    }
                }
                _ => None,
            };

            if let Some(button) = button {
                let kind = if message == WM_LBUTTONDOWN
                    || message == WM_RBUTTONDOWN
                    || message == WM_MBUTTONDOWN
                    || message == WM_XBUTTONDOWN
                {
                    "mouseDown"
                } else {
                    "mouseUp"
                };

                push_macro_event(MacroInputEvent {
                    time_ms: 0,
                    kind: kind.into(),
                    key: None,
                    extended: false,
                    button: Some(button.into()),
                    x: Some(x),
                    y: Some(y),
                    wheel: None,
                });
            } else if message == WM_MOUSEWHEEL {
                let delta = ((data.mouseData >> 16) as u16 as i16) as i32;
                push_macro_event(MacroInputEvent {
                    time_ms: 0,
                    kind: "wheel".into(),
                    key: None,
                    extended: false,
                    button: None,
                    x: Some(x),
                    y: Some(y),
                    wheel: Some(delta),
                });
            }
        }
    }

    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}

fn key_name(vk: u32, _extended: bool) -> String {
    match vk {
        0x41..=0x5A => ((vk as u8) as char).to_ascii_lowercase().to_string(),
        0x30..=0x39 => ((vk as u8) as char).to_string(),
        0x60..=0x69 => format!("num{}", vk - 0x60),
        0x6A => "multiply".into(),
        0x6B => "add".into(),
        0x6D => "subtract".into(),
        0x6E => "decimal".into(),
        0x6F => "divide".into(),
        0x70..=0x87 => format!("f{}", vk - 0x70 + 1),
        0x08 => "backspace".into(),
        0x09 => "tab".into(),
        0x0D => "enter".into(),
        0x10 => "shift".into(),
        0x11 => "ctrl".into(),
        0x12 => "alt".into(),
        0x1B => "esc".into(),
        0x20 => "space".into(),
        0x21 => "pageup".into(),
        0x22 => "pagedown".into(),
        0x23 => "end".into(),
        0x24 => "home".into(),
        0x25 => "left".into(),
        0x26 => "up".into(),
        0x27 => "right".into(),
        0x28 => "down".into(),
        0x2D => "insert".into(),
        0x2E => "delete".into(),
        0x5B => "win".into(),
        0x5C => "rwin".into(),
        0x5D => "apps".into(),
        0x90 => "numlock".into(),
        0xBA => ";".into(),
        0xBB => "=".into(),
        0xBC => ",".into(),
        0xBD => "-".into(),
        0xBE => ".".into(),
        0xBF => "/".into(),
        0xC0 => "`".into(),
        0xDB => "[".into(),
        0xDC => "\\".into(),
        0xDD => "]".into(),
        0xDE => "'".into(),
        other => format!("0x{other:02X}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_bytes_as_base64() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"hello world"), "aGVsbG8gd29ybGQ=");
    }

    #[test]
    fn removes_only_stale_recording_dirs() {
        let root =
            std::env::temp_dir().join(format!("autotask-picker-tests-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);

        let stale_pid = 0xFFFF_FFF0u32;
        let stale = [
            format!("macro-{stale_pid}-1"),
            format!("macro-play-{stale_pid}-2"),
            format!("record-{stale_pid}-3"),
        ];
        let alive = format!("macro-{}-4", std::process::id());
        let unrelated = "other".to_string();

        for name in stale.iter().chain([&alive, &unrelated]) {
            std::fs::create_dir_all(root.join(name)).unwrap();
        }

        remove_stale_temp_dirs(&root, &TEMP_DIR_PREFIXES);

        for name in &stale {
            assert!(!root.join(name).exists(), "{name} 应当被清理");
        }
        assert!(root.join(&alive).exists(), "正在运行的进程目录不能删");
        assert!(root.join(&unrelated).exists(), "无关目录不能删");

        let _ = std::fs::remove_dir_all(&root);
    }
}
