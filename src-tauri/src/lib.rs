mod db;
mod draw;
mod files;
mod lsp;
mod ocr;
mod python_env;
mod script;
mod settings;
mod shortcut;
mod template;

#[cfg(windows)]
mod picker;

/// 非 Windows 平台没有窗口截图与全局快捷键功能，保留同名命令让前端调用时拿到明确的错误
#[cfg(not(windows))]
mod picker {
    use tauri::AppHandle;

    pub fn init() {}

    /// 非 Windows 平台没有临时录制目录需要清理
    pub fn clean_stale_temp_dirs() {}

    /// 非 Windows 平台没有临时录制目录需要清理
    pub fn cleanup_temp_dirs() {}

    /// 非 Windows 平台注册不了全局快捷键，保存设置时也就不做冲突检测
    pub fn probe(_shortcut: &crate::shortcut::Shortcut) -> Result<(), String> {
        Ok(())
    }

    #[tauri::command]
    pub fn pick_windows() -> Result<Vec<serde_json::Value>, String> {
        Err("窗口枚举只支持 Windows".into())
    }

    #[tauri::command]
    pub async fn pick_capture(
        _app: AppHandle,
        _target: Option<i64>,
    ) -> Result<serde_json::Value, String> {
        Err("截图只支持 Windows".into())
    }

    #[tauri::command]
    pub async fn pick_record_start(
        _app: AppHandle,
        _target: Option<i64>,
    ) -> Result<String, String> {
        Err("录屏只支持 Windows".into())
    }

    #[tauri::command]
    pub fn pick_record_stop() -> Result<(), String> {
        Err("录屏只支持 Windows".into())
    }

    #[tauri::command]
    pub async fn pick_record_frame(
        _recording_id: String,
        _index: usize,
    ) -> Result<serde_json::Value, String> {
        Err("录屏只支持 Windows".into())
    }

    #[tauri::command]
    pub fn pick_cancel() -> Result<(), String> {
        Ok(())
    }

    #[tauri::command]
    pub async fn macro_start(
        _app: AppHandle,
        _target: Option<i64>,
    ) -> Result<serde_json::Value, String> {
        Err("键鼠录制只支持 Windows".into())
    }

    #[tauri::command]
    pub fn macro_stop() -> Result<(), String> {
        Err("键鼠录制只支持 Windows".into())
    }

    #[tauri::command]
    pub async fn macro_play_start(
        _app: AppHandle,
        _target: Option<i64>,
        _events: String,
    ) -> Result<serde_json::Value, String> {
        Err("键鼠回放只支持 Windows".into())
    }

    #[tauri::command]
    pub fn macro_play_stop() -> Result<(), String> {
        Err("键鼠回放只支持 Windows".into())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .manage(lsp::LspState::default())
        .manage(script::ScriptState::default())
        .manage(draw::DrawState::default())
        .invoke_handler(tauri::generate_handler![
            lsp::lsp_start,
            lsp::lsp_send,
            lsp::lsp_stop,
            lsp::project_root,
            lsp::workspace_root,
            files::file_metadata,
            files::pick_file,
            files::pick_files,
            files::pick_folder,
            files::read_text_file,
            files::save_file,
            files::write_base64_file,
            files::write_text_file,
            ocr::ocr_image,
            script::script_new,
            script::script_reset,
            script::script_run,
            script::script_stop,
            draw::draw_pick_onnx,
            draw::draw_pick_images,
            draw::draw_start,
            draw::draw_stop,
            db::task_delete,
            db::task_list,
            db::task_open,
            db::task_run,
            db::task_save,
            template::template_delete,
            template::template_list,
            template::template_new,
            template::template_open,
            template::template_reset,
            template::template_run,
            template::template_save,
            settings::settings_get,
            settings::settings_set,
            picker::pick_windows,
            picker::pick_capture,
            picker::pick_record_start,
            picker::pick_record_stop,
            picker::pick_record_frame,
            picker::pick_cancel,
            picker::macro_start,
            picker::macro_stop,
            picker::macro_play_start,
            picker::macro_play_stop
        ])
        .setup(|app| {
            // 坐标需要按物理像素读取，和系统缩放无关
            picker::init();
            // 清理上次运行残留的录制临时目录，避免一直占用空间
            picker::clean_stale_temp_dirs();

            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            // 把数据库里的模板代码同步到 python/templates，脚本与语言服务都能直接导入
            if let Err(error) = template::sync_all(app.handle()) {
                log::warn!("同步模板代码失败：{error}");
            }

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_handle, event| {
            if let tauri::RunEvent::Exit = event {
                // 退出时删掉当前会话的录制临时目录
                picker::cleanup_temp_dirs();
            }
        });
}
