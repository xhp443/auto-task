use rusqlite::{Connection, params};
use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::script::{self, ScriptState};

/// 保存的任务
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub created_at: String,
    pub description: String,
    pub id: i64,
    pub title: String,
}

const DB_FILE: &str = "sqlite.db";

/// 删除任务
#[tauri::command]
pub fn task_delete(app: AppHandle, id: i64) -> Result<(), String> {
    let connection = open(&app)?;

    connection
        .execute("delete from tasks where id = ?1", params![id])
        .map_err(|error| format!("无法删除任务: {error}"))?;

    Ok(())
}

/// 列出已保存的任务，最新的在前
#[tauri::command]
pub fn task_list(app: AppHandle) -> Result<Vec<Task>, String> {
    let connection = open(&app)?;
    let mut statement = connection
        .prepare("select id, title, description, created_at from tasks order by id desc")
        .map_err(|error| format!("无法读取任务: {error}"))?;

    let tasks = statement
        .query_map([], read_task)
        .map_err(|error| format!("无法读取任务: {error}"))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| format!("无法读取任务: {error}"))?;

    Ok(tasks)
}

/// 把任务载入编辑器文件，返回编辑器要加载的内容与任务标题
#[tauri::command]
pub fn task_open(app: AppHandle, id: i64) -> Result<script::PreparedScript, String> {
    let (code, title) = {
        let connection = open(&app)?;

        query_code(&connection, id)?
    };
    let env = crate::python_env::resolve(&app)?;
    let path = script::write_script(&env.root, &code)?;

    Ok(script::PreparedScript {
        content: code,
        path: path.to_string_lossy().to_string(),
        title: Some(title),
    })
}

/// 运行保存的任务
#[tauri::command]
pub fn task_run(
    app: AppHandle,
    state: State<'_, ScriptState>,
    id: i64,
    run_id: String,
) -> Result<(), String> {
    let (code, _) = {
        let connection = open(&app)?;

        query_code(&connection, id)?
    };

    script::run_task_code(&app, state.inner(), run_id, &code)
}

/// 保存编辑器里的脚本，标题与描述取自脚本里的 `Task`
///
/// 传了 `id` 时更新对应任务，否则新增一条。
#[tauri::command]
pub fn task_save(app: AppHandle, code: String, id: Option<i64>) -> Result<Task, String> {
    let env = crate::python_env::resolve(&app)?;
    let script_path = script::write_script(&env.root, &code)?;
    let (title, description) = script::describe(&app, &env, &script_path)?;

    let connection = open(&app)?;

    let id = match id {
        Some(id) => {
            let updated = connection
                .execute(
                    "update tasks set title = ?1, description = ?2, code = ?3 where id = ?4",
                    params![title, description, code, id],
                )
                .map_err(|error| format!("无法更新任务: {error}"))?;

            if updated == 0 {
                return Err(format!("任务不存在：{id}"));
            }

            id
        }
        None => {
            connection
                .execute(
                    "insert into tasks (title, description, code) values (?1, ?2, ?3)",
                    params![title, description, code],
                )
                .map_err(|error| format!("无法保存任务: {error}"))?;

            connection.last_insert_rowid()
        }
    };

    query_task(&connection, id)
}

/// 读任务的代码与标题
fn query_code(connection: &Connection, id: i64) -> Result<(String, String), String> {
    connection
        .query_row(
            "select code, title from tasks where id = ?1",
            params![id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|error| format!("无法读取任务代码: {error}"))
}

fn query_task(connection: &Connection, id: i64) -> Result<Task, String> {
    connection
        .query_row(
            "select id, title, description, created_at from tasks where id = ?1",
            params![id],
            read_task,
        )
        .map_err(|error| format!("无法读取任务: {error}"))
}

fn read_task(row: &rusqlite::Row<'_>) -> rusqlite::Result<Task> {
    Ok(Task {
        created_at: row.get(3)?,
        description: row.get(2)?,
        id: row.get(0)?,
        title: row.get(1)?,
    })
}

/// 打开任务数据库，首次使用时建表
pub(crate) fn open(app: &AppHandle) -> Result<Connection, String> {
    let directory = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位用户数据目录: {error}"))?;

    std::fs::create_dir_all(&directory)
        .map_err(|error| format!("无法创建 {}: {error}", directory.display()))?;

    let connection = Connection::open(directory.join(DB_FILE))
        .map_err(|error| format!("无法打开任务数据库: {error}"))?;

    init_schema(&connection)?;

    Ok(connection)
}

pub(crate) fn init_schema(connection: &Connection) -> Result<(), String> {
    connection
        .execute_batch(
            "create table if not exists tasks (
                id integer primary key autoincrement,
                title text not null,
                description text not null default '',
                code text not null,
                created_at text not null default (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
            );

            create table if not exists settings (
                key text primary key,
                value text not null
            );

            create table if not exists templates (
                id integer primary key autoincrement,
                name text not null unique,
                description text not null default '',
                code text not null,
                created_at text not null default (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
            )",
        )
        .map_err(|error| format!("无法初始化任务数据库: {error}"))
}
