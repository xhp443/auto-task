use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

use crate::lsp::{find_project_root, venv_bin};

/// 资源目录里打包的 Python 运行时
const BUNDLED_RUNTIME_DIR: &str = "py-runtime";

/// 默认模板目录，相对于脚本根目录（`python/`）
pub const DEFAULTS_DIR: &str = "defaults";

/// basedpyright 的 langserver 模块没有 `__main__` 守卫，只能调用入口函数
const LANGSERVER_BOOTSTRAP: &str = "from basedpyright.langserver import main; main()";

/// 运行 Python 代码所需的环境
pub struct PythonEnv {
    /// 脚本根目录：脚本的工作目录，也是模块搜索起点
    pub root: PathBuf,
    /// Python 解释器
    pub python: PathBuf,
    /// ruff 可执行文件
    pub ruff: PathBuf,
}

impl PythonEnv {
    /// 语言服务器的完整命令行：解释器路径 + 参数
    pub fn langserver_command(&self, server: &str) -> Result<(PathBuf, Vec<String>), String> {
        match server {
            // basedpyright 负责任务补全、类型检查与语义高亮
            "python" => Ok((
                self.python.clone(),
                vec![
                    "-c".to_string(),
                    LANGSERVER_BOOTSTRAP.to_string(),
                    "--stdio".to_string(),
                ],
            )),
            // ruff 自带 LSP，负责 lint 诊断（I001 / F401 等）与修复
            "ruff" => Ok((self.ruff.clone(), vec!["server".to_string()])),
            other => Err(format!("未知的语言服务器：{other}")),
        }
    }
}

/// 定位可用的 Python 环境
///
/// 开发时项目里有 `.venv`，直接用当前解释器与语言服务器；
/// 安装后没有 `.venv`，改用安装目录里打包的运行时，脚本目录放在用户数据目录。
pub fn resolve(app: &AppHandle) -> Result<PythonEnv, String> {
    match find_project_root() {
        Some(project) => dev_env(&project),
        None => bundled_env(app),
    }
}

fn dev_env(project: &Path) -> Result<PythonEnv, String> {
    let python = venv_bin(project, "python");

    if !python.exists() {
        return Err(format!(
            "未找到 Python：{}\n请先在项目根目录运行 uv sync",
            python.display()
        ));
    }

    Ok(PythonEnv {
        root: project.join("python"),
        python,
        ruff: venv_bin(project, "ruff"),
    })
}

fn bundled_env(app: &AppHandle) -> Result<PythonEnv, String> {
    let resource = app
        .path()
        .resource_dir()
        .map_err(|error| format!("无法定位安装目录: {error}"))?
        .join(BUNDLED_RUNTIME_DIR);

    let runtime = resource.join("python");
    let python = runtime_bin(&runtime, "python");

    if !python.exists() {
        return Err(format!(
            "安装包缺少 Python 运行时：{}\n请先运行 pnpm python:runtime 再打包",
            python.display()
        ));
    }

    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位用户数据目录: {error}"))?;

    let root = seed_workspace(&resource, &data_dir)?;

    Ok(PythonEnv {
        root,
        python,
        ruff: runtime_bin(&runtime, "ruff"),
    })
}

/// 运行时里可执行文件的位置：Windows 在根目录与 `Scripts`，其他平台在 `bin`
fn runtime_bin(runtime: &Path, name: &str) -> PathBuf {
    #[cfg(windows)]
    {
        if name == "python" {
            runtime.join("python.exe")
        } else {
            runtime.join("Scripts").join(format!("{name}.exe"))
        }
    }

    #[cfg(not(windows))]
    {
        runtime.join("bin").join(name)
    }
}

/// 首次运行时把运行时包、模板与语言服务器配置写进用户目录，脚本目录本身保持可写
///
/// 目录结构与仓库一致：用户目录下的 `pyproject.toml` + `python/` 脚本根目录，
/// 这样 `extraPaths` 之类的相对路径配置不需要改写。
fn seed_workspace(resource: &Path, data_dir: &Path) -> Result<PathBuf, String> {
    let root = data_dir.join("python");

    std::fs::create_dir_all(root.join("scripts"))
        .map_err(|error| format!("无法创建 {}: {error}", root.display()))?;

    // 运行时包随应用更新覆盖，避免旧版本残留在用户目录
    let package = root.join("autotask");

    if package.exists() {
        std::fs::remove_dir_all(&package)
            .map_err(|error| format!("无法更新 {}: {error}", package.display()))?;
    }

    copy_dir(&resource.join("autotask"), &package)?;

    // 默认模板由安装包提供，随应用更新覆盖
    let defaults = root.join(DEFAULTS_DIR);

    if defaults.exists() {
        std::fs::remove_dir_all(&defaults)
            .map_err(|error| format!("无法更新 {}: {error}", defaults.display()))?;
    }

    copy_dir(&resource.join(DEFAULTS_DIR), &defaults)?;

    // 语言服务器与 ruff 的配置由安装包提供，随应用更新覆盖
    let pyproject = data_dir.join("pyproject.toml");

    std::fs::copy(resource.join("pyproject.toml"), &pyproject)
        .map(|_| ())
        .map_err(|error| format!("无法写入 {}: {error}", pyproject.display()))?;

    Ok(root)
}

fn copy_dir(from: &Path, to: &Path) -> Result<(), String> {
    std::fs::create_dir_all(to).map_err(|error| format!("无法创建 {}: {error}", to.display()))?;

    let entries =
        std::fs::read_dir(from).map_err(|error| format!("无法读取 {}: {error}", from.display()))?;

    for entry in entries.flatten() {
        let path = entry.path();
        let target = to.join(entry.file_name());

        if path.is_dir() {
            copy_dir(&path, &target)?;
        } else {
            std::fs::copy(&path, &target)
                .map(|_| ())
                .map_err(|error| format!("无法复制 {}: {error}", path.display()))?;
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::PythonEnv;
    use std::path::PathBuf;

    fn env() -> PythonEnv {
        PythonEnv {
            root: PathBuf::from("python"),
            python: PathBuf::from("python.exe"),
            ruff: PathBuf::from("ruff.exe"),
        }
    }

    #[test]
    fn basedpyright_uses_bootstrap() {
        let (program, args) = env()
            .langserver_command("python")
            .expect("basedpyright 命令");

        assert_eq!(program, PathBuf::from("python.exe"));
        assert_eq!(args.last().map(String::as_str), Some("--stdio"));
        assert!(args.contains(&"from basedpyright.langserver import main; main()".to_string()));
    }

    #[test]
    fn ruff_runs_its_own_language_server() {
        let (program, args) = env().langserver_command("ruff").expect("ruff 命令");

        assert_eq!(program, PathBuf::from("ruff.exe"));
        assert_eq!(args, vec!["server".to_string()]);
    }

    #[test]
    fn rejects_unknown_server() {
        let error = env()
            .langserver_command("pylsp")
            .err()
            .expect("未知服务器应当报错");

        assert!(
            error.contains("未知的语言服务器"),
            "unexpected error: {error}"
        );
    }
}
