//! 全局设置：交互方式与截图方式。
//!
//! 设置和任务放在同一个库里（`settings` 表的 k/v），读取时把库里的值合并到默认值上，
//! 因此新增配置项不需要迁移：老用户下次启动就会拿到新默认值。
//!
//! 脚本运行时由 [`to_env`] 序列化成 JSON 注入 `AUTOTASK_SETTINGS` 环境变量，
//! Python 侧见 `python/autotask/utils/config.py`。

use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::db;
use crate::shortcut;

/// 注入给 Python 的环境变量名
pub const SETTINGS_ENV: &str = "AUTOTASK_SETTINGS";

/// 库里的键名，与前端使用的字段名一致
const CAPTURE_KEY: &str = "captureMethod";
const INPUT_KEY: &str = "inputMethod";
const PICK_KEY: &str = "pickShortcut";

/// 按键与鼠标的触发方式
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum InputMethod {
    /// 向窗口投递按键消息，不需要窗口在前台
    PostMessage,
    /// 前台注入真实输入事件
    SendInput,
    /// 通过罗技 G HUB 虚拟总线驱动注入，事件与真实硬件一致
    Lghub,
}

impl InputMethod {
    const ALL: [Self; 3] = [Self::PostMessage, Self::SendInput, Self::Lghub];

    fn as_str(self) -> &'static str {
        match self {
            Self::PostMessage => "post_message",
            Self::SendInput => "send_input",
            Self::Lghub => "lghub",
        }
    }

    fn parse(value: &str) -> Option<Self> {
        Self::ALL
            .into_iter()
            .find(|method| method.as_str() == value)
    }
}

/// 截图方式
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CaptureMethod {
    /// Windows Graphics Capture，抓目标窗口客户区
    Wgc,
    /// Desktop Duplication，抓目标窗口所在显示器
    Dxgi,
}

impl CaptureMethod {
    const ALL: [Self; 2] = [Self::Wgc, Self::Dxgi];

    fn as_str(self) -> &'static str {
        match self {
            Self::Wgc => "wgc",
            Self::Dxgi => "dxgi",
        }
    }

    fn parse(value: &str) -> Option<Self> {
        Self::ALL
            .into_iter()
            .find(|method| method.as_str() == value)
    }
}

/// 全局设置
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub capture_method: CaptureMethod,
    pub input_method: InputMethod,
    /// 开始 / 停止录屏用的全局快捷键，规范化后的文本（如 `Ctrl+Alt+C`）
    pub pick_shortcut: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            capture_method: CaptureMethod::Wgc,
            input_method: InputMethod::PostMessage,
            pick_shortcut: shortcut::DEFAULT.to_string(),
        }
    }
}

/// 读取设置，库里缺失或非法的项退回默认值
pub(crate) fn read_settings(connection: &Connection) -> Result<Settings, String> {
    let mut statement = connection
        .prepare("select key, value from settings")
        .map_err(|error| format!("无法读取设置: {error}"))?;

    let rows = statement
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|error| format!("无法读取设置: {error}"))?;

    let mut settings = Settings::default();

    for row in rows {
        let (key, value) = row.map_err(|error| format!("无法读取设置: {error}"))?;

        match key.as_str() {
            INPUT_KEY => match InputMethod::parse(&value) {
                Some(method) => settings.input_method = method,
                // 旧版本里的 Logitech HID 已移除，按最接近的前台注入处理
                None if value == "logi" => {
                    log::warn!("Logitech HID 交互方式已移除，改用 SendInput");
                    settings.input_method = InputMethod::SendInput;
                }
                // 手改库不该让设置页打不开，只丢这一项
                None => log::warn!("未知的交互方式：{value}"),
            },
            CAPTURE_KEY => match CaptureMethod::parse(&value) {
                Some(method) => settings.capture_method = method,
                // 旧版本的「屏幕 / 窗口」截图已合并成按目标窗口抓取的 WGC
                None if value == "screen" || value == "window" => {
                    log::warn!("截图方式 {value} 已移除，改用 WGC 抓目标窗口");
                    settings.capture_method = CaptureMethod::Wgc;
                }
                None => log::warn!("未知的截图方式：{value}"),
            },
            PICK_KEY => match shortcut::parse(&value) {
                // 统一成规范写法，界面上看到的和注册用的完全一致
                Ok(parsed) => settings.pick_shortcut = parsed.label,
                Err(error) => log::warn!("录屏快捷键不可用（{value}）：{error}"),
            },
            other => log::warn!("未知的设置项：{other}"),
        }
    }

    Ok(settings)
}

/// 写入设置
///
/// 只覆盖已知的项，库里其他行原样保留，方便后续版本增减配置而不互相清空。
pub(crate) fn write_settings(
    connection: &mut Connection,
    settings: &Settings,
) -> Result<(), String> {
    let entries = [
        (INPUT_KEY, settings.input_method.as_str()),
        (CAPTURE_KEY, settings.capture_method.as_str()),
        (PICK_KEY, settings.pick_shortcut.as_str()),
    ];
    let transaction = connection
        .transaction()
        .map_err(|error| format!("无法保存设置: {error}"))?;

    for (key, value) in entries {
        transaction
            .execute(
                "insert into settings (key, value) values (?1, ?2)
                 on conflict(key) do update set value = excluded.value",
                params![key, value],
            )
            .map_err(|error| format!("无法保存设置: {error}"))?;
    }

    transaction
        .commit()
        .map_err(|error| format!("无法保存设置: {error}"))
}

/// 序列化成注入给 Python 的 JSON
pub(crate) fn to_env(settings: &Settings) -> Result<String, String> {
    serde_json::to_string(settings).map_err(|error| format!("无法序列化设置: {error}"))
}

/// 读取设置，供脚本运行时注入
pub(crate) fn load(app: &AppHandle) -> Result<Settings, String> {
    read_settings(&db::open(app)?)
}

/// 读取全局设置
#[tauri::command]
pub fn settings_get(app: AppHandle) -> Result<Settings, String> {
    load(&app)
}

/// 保存全局设置，返回落库后的值
#[tauri::command]
pub fn settings_set(app: AppHandle, settings: Settings) -> Result<Settings, String> {
    // 快捷键先校验再落库，非法值不该等到录屏时才报错
    let pick_shortcut = shortcut::parse(&settings.pick_shortcut)?;

    let mut connection = db::open(&app)?;
    let stored = read_settings(&connection)?;

    // 只有换了快捷键才试注册一次，避免别的设置因为被占用的快捷键一起存不进去
    if pick_shortcut.label != stored.pick_shortcut {
        crate::picker::probe(&pick_shortcut)?;
    }

    let settings = Settings {
        pick_shortcut: pick_shortcut.label,
        ..settings
    };

    write_settings(&mut connection, &settings)?;

    read_settings(&connection)
}

#[cfg(test)]
mod tests {
    use super::{CaptureMethod, InputMethod, Settings, read_settings, to_env, write_settings};
    use rusqlite::Connection;

    fn connection() -> Connection {
        let connection = Connection::open_in_memory().expect("内存库");

        crate::db::init_schema(&connection).expect("建表");

        connection
    }

    #[test]
    fn reads_defaults_from_empty_table() {
        let settings = read_settings(&connection()).expect("默认设置");

        assert_eq!(settings, Settings::default());
        assert_eq!(settings.input_method, InputMethod::PostMessage);
        assert_eq!(settings.capture_method, CaptureMethod::Wgc);
    }

    #[test]
    fn keeps_stored_values() {
        let mut connection = connection();
        let settings = Settings {
            capture_method: CaptureMethod::Dxgi,
            input_method: InputMethod::SendInput,
            pick_shortcut: "Ctrl+Shift+F9".to_string(),
        };

        write_settings(&mut connection, &settings).expect("写入设置");

        assert_eq!(read_settings(&connection).expect("读取设置"), settings);
    }

    #[test]
    fn normalizes_pick_shortcut_on_read() {
        let connection = connection();

        connection
            .execute(
                "insert into settings (key, value) values ('pickShortcut', 'shift+ctrl+f9')",
                [],
            )
            .unwrap();

        // 手写或旧版本存进去的写法会被规范成同一种
        assert_eq!(
            read_settings(&connection).expect("读取设置").pick_shortcut,
            "Ctrl+Shift+F9"
        );
    }

    #[test]
    fn falls_back_on_unknown_value() {
        let connection = connection();

        connection
            .execute(
                "insert into settings (key, value) values ('inputMethod', 'telepathy')",
                [],
            )
            .unwrap();
        connection
            .execute(
                "insert into settings (key, value) values ('captureMethod', 'dxgi')",
                [],
            )
            .unwrap();

        let settings = read_settings(&connection).expect("读取设置");

        // 非法项退回默认值，合法项照常生效
        assert_eq!(settings.input_method, InputMethod::PostMessage);
        assert_eq!(settings.capture_method, CaptureMethod::Dxgi);
    }

    #[test]
    fn migrates_removed_capture_methods() {
        for value in ["screen", "window"] {
            let connection = connection();

            connection
                .execute(
                    "insert into settings (key, value) values ('captureMethod', ?1)",
                    [value],
                )
                .unwrap();

            // 屏幕 / 窗口两种截图已合并为按目标窗口抓取的 WGC
            assert_eq!(
                read_settings(&connection).expect("读取设置").capture_method,
                CaptureMethod::Wgc
            );
        }
    }

    #[test]
    fn serializes_for_python() {
        let settings = Settings {
            capture_method: CaptureMethod::Dxgi,
            input_method: InputMethod::SendInput,
            ..Settings::default()
        };

        // Python 侧按这些键名与取值解析，改名要同步改 `python/autotask/utils/config.py`
        assert_eq!(
            to_env(&settings).unwrap(),
            r#"{"captureMethod":"dxgi","inputMethod":"send_input","pickShortcut":"Ctrl+Alt+C"}"#
        );
    }

    #[test]
    fn accepts_frontend_payload() {
        // 前端传 camelCase 键、snake_case 值
        let settings: Settings = serde_json::from_str(
            r#"{"captureMethod":"wgc","inputMethod":"send_input","pickShortcut":"Ctrl+Alt+F8"}"#,
        )
        .expect("解析前端设置");

        assert_eq!(settings.capture_method, CaptureMethod::Wgc);
        assert_eq!(settings.input_method, InputMethod::SendInput);
        assert_eq!(settings.pick_shortcut, "Ctrl+Alt+F8");

        // 旧版本没有这个字段时用默认值，不能让设置页打不开
        let legacy: Settings =
            serde_json::from_str(r#"{"captureMethod":"wgc","inputMethod":"send_input"}"#)
                .expect("解析旧版设置");

        assert_eq!(legacy.pick_shortcut, super::shortcut::DEFAULT);

        // 未知取值在进入数据库之前就被拒绝
        assert!(serde_json::from_str::<Settings>(r#"{"inputMethod":"telepathy"}"#).is_err());
    }

    #[test]
    fn serializes_every_input_method() {
        // 取值的字符串同时被 Python 与前端使用，改名要三处一起改
        for (method, value) in [
            (InputMethod::PostMessage, "post_message"),
            (InputMethod::SendInput, "send_input"),
            (InputMethod::Lghub, "lghub"),
        ] {
            let settings = Settings {
                input_method: method,
                ..Settings::default()
            };

            assert_eq!(InputMethod::parse(value), Some(method));

            // 落库、注入 Python、返回前端用的都是这串值，序列化与反序列化必须一致
            let json = to_env(&settings).unwrap();

            assert!(json.contains(value));

            let parsed: Settings = serde_json::from_str(&json).expect("解析设置");

            assert_eq!(parsed.input_method, method);
        }
    }

    #[test]
    fn keeps_unknown_rows() {
        let mut connection = connection();

        connection
            .execute(
                "insert into settings (key, value) values ('futureOption', 'x')",
                [],
            )
            .unwrap();

        write_settings(&mut connection, &Settings::default()).expect("写入设置");

        let count: i64 = connection
            .query_row(
                "select count(*) from settings where key = 'futureOption'",
                [],
                |row| row.get(0),
            )
            .unwrap();

        assert_eq!(count, 1);
    }
}
