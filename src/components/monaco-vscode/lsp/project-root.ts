import { projectRoot, workspaceRoot } from '@/utils/invoke'
import { lazyAsync } from '@/utils/lazy'
import { isTauriRuntime } from '@/utils/tauri'

/**
 * 脚本根目录：开发时是项目里的 `python/`，安装后是用户数据目录下的 `python/`
 *
 * 用于定位脚本文件与语言服务器的进程工作目录。
 */
export const getProjectRoot = lazyAsync(async () => {
  return isTauriRuntime() ? projectRoot() : '/workspace'
})

/**
 * 语言服务器的工作区根目录：`pyproject.toml` 所在的目录
 */
export const getWorkspaceRoot = lazyAsync(async () => {
  return isTauriRuntime() ? workspaceRoot() : '/workspace'
})
