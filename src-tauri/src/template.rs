//! 模板代码：保存在数据库，启动与保存时同步到脚本根目录下的 `templates/`，供脚本导入复用。

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use tauri::{AppHandle, State};

use crate::db;
use crate::python_env::DEFAULTS_DIR;
use crate::script::{self, ScriptState};

/// 模板文件所在目录，相对于脚本根目录（`python/`）
pub const TEMPLATE_DIR: &str = "templates";

/// 新建模板时编辑的默认文件，保存在 `templates/` 下
const TEMPLATE_DEFAULT_FILE: &str = "default.py";
/// 默认模板内容，相对于 `defaults/` 目录
const TEMPLATE_SOURCE_FILE: &str = "template.py";

const PACKAGE_INIT: &str = "__init__.py";
const PACKAGE_INIT_CONTENT: &str = "\"\"\"用户模板代码包。\"\"\"\n";

const PYTHON_KEYWORDS: &[&str] = &[
    "False", "None", "True", "and", "as", "assert", "async", "await", "break", "class", "continue",
    "def", "del", "elif", "else", "except", "finally", "for", "from", "global", "if", "import",
    "in", "is", "lambda", "nonlocal", "not", "or", "pass", "raise", "return", "try", "while",
    "with", "yield",
];

/// 已保存的模板
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Template {
    pub created_at: String,
    pub description: String,
    pub id: i64,
    pub name: String,
}

/// 打开模板时返回给编辑器的内容与真实文件路径
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparedTemplate {
    pub content: String,
    pub description: String,
    pub id: Option<i64>,
    pub name: String,
    pub path: String,
}

/// 列出已保存的模板，按名称排序
#[tauri::command]
pub fn template_list(app: AppHandle) -> Result<Vec<Template>, String> {
    let connection = db::open(&app)?;
    let mut statement = connection
        .prepare(
            "select id, name, description, created_at from templates order by name collate nocase",
        )
        .map_err(|error| format!("无法读取模板: {error}"))?;

    let templates = statement
        .query_map([], read_template)
        .map_err(|error| format!("无法读取模板: {error}"))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| format!("无法读取模板: {error}"))?;

    Ok(templates)
}

/// 打开模板，把代码写入 `python/templates/` 后返回编辑器需要的内容与路径
#[tauri::command]
pub fn template_open(app: AppHandle, id: i64) -> Result<PreparedTemplate, String> {
    let connection = db::open(&app)?;
    let (name, description, content) = connection
        .query_row(
            "select name, description, code from templates where id = ?1",
            params![id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            },
        )
        .map_err(|error| format!("无法读取模板代码: {error}"))?;

    let env = crate::python_env::resolve(&app)?;
    let path = write_template(&env.root, &name, &content)?;

    Ok(PreparedTemplate {
        content,
        description,
        id: Some(id),
        name,
        path: path.to_string_lossy().to_string(),
    })
}

/// 新建模板：用默认模板覆盖默认文件并返回给编辑器
#[tauri::command]
pub fn template_new(app: AppHandle) -> Result<PreparedTemplate, String> {
    let env = crate::python_env::resolve(&app)?;
    let content = read_default_template(&env.root)?;
    let path = write_template(
        &env.root,
        TEMPLATE_DEFAULT_FILE.trim_end_matches(".py"),
        &content,
    )?;

    Ok(PreparedTemplate {
        content,
        description: String::new(),
        id: None,
        name: String::new(),
        path: path.to_string_lossy().to_string(),
    })
}

/// 保存模板：传了 `id` 时更新，否则新增；同时同步对应文件
#[tauri::command]
pub fn template_save(
    app: AppHandle,
    id: Option<i64>,
    name: String,
    description: String,
    code: String,
) -> Result<Template, String> {
    let name = validate_name(&name)?;
    let description = description.trim().to_string();
    let connection = db::open(&app)?;

    let duplicate: Option<i64> = connection
        .query_row(
            "select id from templates where name = ?1 and id <> ?2",
            params![&name, id.unwrap_or(0)],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| format!("无法检查模板名称: {error}"))?;

    if duplicate.is_some() {
        return Err(format!("模板名称已存在：{name}"));
    }

    let previous_name = match id {
        Some(id) => {
            let existing: Option<String> = connection
                .query_row(
                    "select name from templates where id = ?1",
                    params![id],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|error| format!("无法读取模板: {error}"))?;

            Some(existing.ok_or_else(|| format!("模板不存在：{id}"))?)
        }
        None => None,
    };

    let env = crate::python_env::resolve(&app)?;
    let saved_id = match id {
        Some(id) => {
            connection
                .execute(
                    "update templates set name = ?1, description = ?2, code = ?3 where id = ?4",
                    params![&name, &description, &code, id],
                )
                .map_err(|error| format!("无法更新模板: {error}"))?;

            id
        }
        None => {
            connection
                .execute(
                    "insert into templates (name, description, code) values (?1, ?2, ?3)",
                    params![&name, &description, &code],
                )
                .map_err(|error| format!("无法保存模板: {error}"))?;

            connection.last_insert_rowid()
        }
    };

    write_template(&env.root, &name, &code)?;

    if let Some(old_name) = previous_name {
        if old_name != name {
            let _ = std::fs::remove_file(template_path(&env.root, &old_name));
        }
    }

    query_template(&connection, saved_id)
}

/// 删除模板，同时移除对应的模板文件
#[tauri::command]
pub fn template_delete(app: AppHandle, id: i64) -> Result<(), String> {
    let connection = db::open(&app)?;
    let name: Option<String> = connection
        .query_row(
            "select name from templates where id = ?1",
            params![id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| format!("无法读取模板: {error}"))?;

    let Some(name) = name else {
        return Ok(());
    };

    connection
        .execute("delete from templates where id = ?1", params![id])
        .map_err(|error| format!("无法删除模板: {error}"))?;

    let env = crate::python_env::resolve(&app)?;
    let _ = std::fs::remove_file(template_path(&env.root, &name));

    Ok(())
}

/// 用默认模板内容重置指定模板文件，返回重置后的内容
#[tauri::command]
pub fn template_reset(app: AppHandle, path: String) -> Result<String, String> {
    let env = crate::python_env::resolve(&app)?;
    let target = resolve_template_file(&env.root, &path)?;
    let content = read_default_template(&env.root)?;

    std::fs::write(&target, &content)
        .map_err(|error| format!("无法写入模板 {}: {error}", target.display()))?;

    Ok(content)
}

/// 运行当前编辑器里的模板代码
#[tauri::command]
pub fn template_run(
    app: AppHandle,
    state: State<'_, ScriptState>,
    run_id: String,
    path: String,
    code: String,
) -> Result<(), String> {
    let env = crate::python_env::resolve(&app)?;
    let script = resolve_template_file(&env.root, &path)?;

    std::fs::write(&script, code)
        .map_err(|error| format!("无法写入模板 {}: {error}", script.display()))?;

    script::run_template_file(&app, state.inner(), run_id, &script)
}

/// 启动时把所有模板从数据库同步到 `python/templates/`
pub fn sync_all(app: &AppHandle) -> Result<(), String> {
    let env = crate::python_env::resolve(app)?;
    let connection = db::open(app)?;
    let mut statement = connection
        .prepare("select name, code from templates")
        .map_err(|error| format!("无法读取模板: {error}"))?;

    let rows = statement
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|error| format!("无法读取模板: {error}"))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| format!("无法读取模板: {error}"))?;

    let directory = templates_dir(&env.root);
    std::fs::create_dir_all(&directory)
        .map_err(|error| format!("无法创建 {}: {error}", directory.display()))?;
    ensure_init(&directory)?;

    let mut expected = HashSet::new();
    expected.insert(PACKAGE_INIT.to_string());
    expected.insert(TEMPLATE_DEFAULT_FILE.to_string());

    for (raw_name, code) in rows {
        let name = match validate_name(&raw_name) {
            Ok(name) => name,
            Err(error) => {
                log::warn!("跳过无效的模板名称 {raw_name:?}：{error}");
                continue;
            }
        };

        let file_name = format!("{name}.py");
        std::fs::write(directory.join(&file_name), code)
            .map_err(|error| format!("无法写入模板 {name}: {error}"))?;
        expected.insert(file_name);
    }

    let entries = std::fs::read_dir(&directory)
        .map_err(|error| format!("无法读取 {}: {error}", directory.display()))?;

    for entry in entries.flatten() {
        let path = entry.path();
        let Some(file_name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };

        if path.is_file() && file_name.ends_with(".py") && !expected.contains(file_name) {
            let _ = std::fs::remove_file(path);
        }
    }

    Ok(())
}

fn query_template(connection: &Connection, id: i64) -> Result<Template, String> {
    connection
        .query_row(
            "select id, name, description, created_at from templates where id = ?1",
            params![id],
            read_template,
        )
        .map_err(|error| format!("无法读取模板: {error}"))
}

fn read_template(row: &rusqlite::Row<'_>) -> rusqlite::Result<Template> {
    Ok(Template {
        created_at: row.get(3)?,
        description: row.get(2)?,
        id: row.get(0)?,
        name: row.get(1)?,
    })
}

fn templates_dir(root: &Path) -> PathBuf {
    root.join(TEMPLATE_DIR)
}

fn read_default_template(root: &Path) -> Result<String, String> {
    let path = root.join(DEFAULTS_DIR).join(TEMPLATE_SOURCE_FILE);

    std::fs::read_to_string(&path)
        .map_err(|error| format!("无法读取模板默认内容 {}: {error}", path.display()))
}

fn resolve_template_file(root: &Path, path: &str) -> Result<PathBuf, String> {
    let directory = templates_dir(root);

    std::fs::create_dir_all(&directory)
        .map_err(|error| format!("无法创建 {}: {error}", directory.display()))?;
    ensure_init(&directory)?;

    let directory = directory
        .canonicalize()
        .map_err(|error| format!("无法读取模板目录 {}: {error}", directory.display()))?;
    let candidate = PathBuf::from(path);
    let parent = candidate
        .parent()
        .and_then(|parent| parent.canonicalize().ok())
        .ok_or_else(|| format!("模板路径无效：{path}"))?;

    if parent != directory {
        return Err("只能操作 python/templates 目录下的模板文件".into());
    }

    let Some(file_name) = candidate.file_name().and_then(|name| name.to_str()) else {
        return Err(format!("模板路径无效：{path}"));
    };

    if !file_name.ends_with(".py") {
        return Err(format!("模板文件必须是 .py 文件：{file_name}"));
    }

    Ok(directory.join(file_name))
}

fn template_path(root: &Path, name: &str) -> PathBuf {
    templates_dir(root).join(format!("{name}.py"))
}

fn ensure_init(directory: &Path) -> Result<(), String> {
    let path = directory.join(PACKAGE_INIT);

    if path.exists() {
        return Ok(());
    }

    std::fs::write(&path, PACKAGE_INIT_CONTENT)
        .map_err(|error| format!("无法写入 {}: {error}", path.display()))
}

fn write_template(root: &Path, name: &str, code: &str) -> Result<PathBuf, String> {
    let directory = templates_dir(root);
    std::fs::create_dir_all(&directory)
        .map_err(|error| format!("无法创建 {}: {error}", directory.display()))?;
    ensure_init(&directory)?;

    let path = template_path(root, name);
    std::fs::write(&path, code)
        .map_err(|error| format!("无法写入模板 {}: {error}", path.display()))?;

    Ok(path)
}

fn validate_name(name: &str) -> Result<String, String> {
    let name = name.trim();

    if name.is_empty() {
        return Err("模板名称不能为空".into());
    }

    if name == "__init__" {
        return Err("模板名称不能是 __init__".into());
    }

    if name == TEMPLATE_DEFAULT_FILE.trim_end_matches(".py") {
        return Err(format!("模板名称不能是默认模板文件名：{name}"));
    }

    let mut chars = name.chars();
    let first = chars.next().expect("非空名称一定有首字符");

    if !(first.is_alphabetic() || first == '_')
        || !chars.all(|ch| ch.is_alphanumeric() || ch == '_')
    {
        return Err("模板名称只能包含字母、数字和下划线，且不能以数字开头".into());
    }

    if PYTHON_KEYWORDS.contains(&name) {
        return Err(format!("模板名称不能是 Python 关键字：{name}"));
    }

    if is_reserved_windows_name(name) {
        return Err(format!("模板名称不能使用 Windows 保留名：{name}"));
    }

    Ok(name.to_string())
}

fn is_reserved_windows_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();

    if matches!(lower.as_str(), "con" | "prn" | "aux" | "nul") {
        return true;
    }

    ["com", "lpt"].iter().any(|prefix| {
        lower.strip_prefix(prefix).is_some_and(|rest| {
            rest.len() == 1 && rest.as_bytes()[0].is_ascii_digit() && rest.as_bytes()[0] != b'0'
        })
    })
}
