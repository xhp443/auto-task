use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;

/// 文件元信息，字段与 monaco 的 `IStat` 对应
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileMetadata {
    pub is_directory: bool,
    pub mtime: f64,
    pub size: u64,
}

/// 读取文件元信息，文件不存在时返回 `None`
#[tauri::command]
pub fn file_metadata(path: String) -> Result<Option<FileMetadata>, String> {
    let path = native_path(&path);

    match std::fs::metadata(&path) {
        Ok(metadata) => Ok(Some(FileMetadata {
            is_directory: metadata.is_dir(),
            mtime: mtime_millis(&metadata),
            size: metadata.len(),
        })),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("无法读取 {}: {error}", path.display())),
    }
}

/// 以文本形式读取文件，文件不存在时返回 `None`
///
/// 只用于编辑器把文件读进模型，非 UTF-8 的内容用替换字符兜底。
#[tauri::command]
pub fn read_text_file(path: String) -> Result<Option<String>, String> {
    let path = native_path(&path);

    match std::fs::read(&path) {
        Ok(bytes) => Ok(Some(String::from_utf8_lossy(&bytes).into_owned())),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("无法读取 {}: {error}", path.display())),
    }
}

/// 写入文本文件，父目录不存在时自动创建
///
/// 编辑器按 Ctrl+S 时走这里；内容来自编辑器缓冲区，固定按 UTF-8 写盘。
#[tauri::command]
pub fn write_text_file(path: String, content: String) -> Result<(), String> {
    let path = native_path(&path);

    write_bytes(&path, content.as_bytes())
}

/// 写入 base64 编码的二进制文件，父目录不存在时自动创建
#[tauri::command]
pub fn write_base64_file(path: String, content: String) -> Result<(), String> {
    let bytes = decode_base64(&content)?;
    let path = native_path(&path);

    write_bytes(&path, &bytes)
}

fn write_bytes(path: &Path, content: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("无法创建 {}: {error}", parent.display()))?;
    }

    std::fs::write(path, content).map_err(|error| format!("无法写入 {}: {error}", path.display()))
}

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let mut output = Vec::with_capacity(input.len() / 4 * 3);
    let mut buffer = 0u32;
    let mut bits = 0u32;
    let mut padding = false;

    for byte in input.bytes() {
        if byte.is_ascii_whitespace() {
            continue;
        }

        if byte == b'=' {
            padding = true;
            continue;
        }

        if padding {
            return Err("base64 内容无效：填充符后还有数据".into());
        }

        let value = base64_value(byte).ok_or_else(|| "base64 内容无效".to_string())?;
        buffer = (buffer << 6) | u32::from(value);
        bits += 6;

        if bits >= 8 {
            bits -= 8;
            output.push((buffer >> bits) as u8);
            buffer &= (1 << bits) - 1;
        }
    }

    Ok(output)
}

fn base64_value(byte: u8) -> Option<u8> {
    match byte {
        b'A'..=b'Z' => Some(byte - b'A'),
        b'a'..=b'z' => Some(byte - b'a' + 26),
        b'0'..=b'9' => Some(byte - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

/// 选择单个文件，返回选中的路径；取消时返回 `None`
#[tauri::command]
pub async fn pick_file(title: Option<String>, extensions: Option<Vec<String>>) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        file_dialog(title, extensions)
            .pick_file()
            .map(|path| path.to_string_lossy().into_owned())
    })
    .await
    .ok()
    .flatten()
}

/// 选择多个文件，返回选中的路径列表；取消时返回空列表
#[tauri::command]
pub async fn pick_files(title: Option<String>, extensions: Option<Vec<String>>) -> Vec<String> {
    tauri::async_runtime::spawn_blocking(move || {
        file_dialog(title, extensions)
            .pick_files()
            .unwrap_or_default()
            .into_iter()
            .map(|path| path.to_string_lossy().into_owned())
            .collect()
    })
    .await
    .unwrap_or_default()
}

/// 选择单个文件夹，返回选中的路径；取消时返回 `None`
#[tauri::command]
pub async fn pick_folder(title: Option<String>) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        file_dialog(title, None)
            .pick_folder()
            .map(|path| path.to_string_lossy().into_owned())
    })
    .await
    .ok()
    .flatten()
}

/// 选择保存文件的路径，取消时返回 `None`
#[tauri::command]
pub async fn save_file(
    title: Option<String>,
    default_name: Option<String>,
    extensions: Option<Vec<String>>,
) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = file_dialog(title, extensions);

        if let Some(name) = default_name.filter(|value| !value.trim().is_empty()) {
            dialog = dialog.set_file_name(name);
        }

        dialog
            .save_file()
            .map(|path| path.to_string_lossy().into_owned())
    })
    .await
    .ok()
    .flatten()
}

fn file_dialog(title: Option<String>, extensions: Option<Vec<String>>) -> rfd::FileDialog {
    let mut dialog = rfd::FileDialog::new();

    if let Some(title) = title.filter(|value| !value.trim().is_empty()) {
        dialog = dialog.set_title(title);
    }

    if let Some(extensions) = extensions.filter(|items| !items.is_empty()) {
        let refs: Vec<&str> = extensions.iter().map(|item| item.as_str()).collect();
        dialog = dialog.add_filter("支持的文件", &refs);
    }

    dialog
}

fn mtime_millis(metadata: &std::fs::Metadata) -> f64 {
    metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map_or(0.0, |duration| duration.as_millis() as f64)
}

/// 编辑器传来的是 URI 的 `fsPath`，Windows 下可能带着 URI 风格的 `/c:/...` 前缀
fn native_path(path: &str) -> PathBuf {
    #[cfg(windows)]
    {
        let trimmed = path.strip_prefix('/').unwrap_or(path);
        let bytes = trimmed.as_bytes();

        if bytes.len() > 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
            return PathBuf::from(trimmed.replace('/', std::path::MAIN_SEPARATOR_STR));
        }
    }

    PathBuf::from(path)
}

#[cfg(test)]
mod tests {
    use super::{file_metadata, native_path, read_text_file, write_text_file};

    #[test]
    fn reads_existing_file() {
        let file = std::env::current_exe().expect("current exe");

        let path = file.to_string_lossy().to_string();

        assert!(file_metadata(path.clone()).unwrap().is_some());
        assert!(read_text_file(path).unwrap().is_some());
    }

    #[test]
    fn reports_missing_file_as_none() {
        let missing = "__definitely_not_a_real_file__.pyi".to_string();

        assert!(file_metadata(missing.clone()).unwrap().is_none());
        assert!(read_text_file(missing).unwrap().is_none());
    }

    #[test]
    fn writes_text_file() {
        let path = std::env::temp_dir().join(format!(
            "autotask-write-{}-{}.py",
            std::process::id(),
            "你好"
        ));
        let file = path.to_string_lossy().to_string();

        write_text_file(file.clone(), "print('你好')".to_string()).unwrap();

        assert_eq!(
            read_text_file(file).unwrap().as_deref(),
            Some("print('你好')")
        );

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    #[cfg(windows)]
    fn strips_uri_slash_prefix() {
        let path = native_path("/c:/Windows/System32/drivers/etc/hosts");
        assert_eq!(
            path.to_string_lossy(),
            r"c:\Windows\System32\drivers\etc\hosts"
        );
    }
}
