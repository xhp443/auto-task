import type { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri'
import type { IFileSystemProviderWithFileReadWriteCapability } from '@codingame/monaco-vscode-files-service-override'

import {
  FileSystemProviderCapabilities,
  FileSystemProviderError,
  FileSystemProviderErrorCode,
  FileType,
  registerFileSystemOverlay
} from '@codingame/monaco-vscode-files-service-override'
import { noop } from 'es-toolkit'

import { fileMetadata, readTextFile, writeTextFile } from '@/utils/invoke'
import { isTauriRuntime } from '@/utils/tauri'

const noEvent = () => ({ dispose: noop })

/**
 * 让 `file:` scheme 接到真实磁盘。
 *
 * monaco-vscode-api 默认把 `file:` 指向一个内存文件系统，语言服务器返回的真实路径
 * （例如 basedpyright 的 typeshed 存根）读不到，ctrl+左键会报「无法读取文件」。
 * 这里注册一个 overlay，把它接到 Tauri 的文件读写命令上。
 *
 * 声明 `Readonly` 会让文件服务把模型标成只读、编辑器无法输入，所以能力里保留写入，
 * 只放开读写两种操作，其余仍拒绝。
 */
export function registerTauriFileSystem() {
  if (!isTauriRuntime()) return noop

  const registration = registerFileSystemOverlay(1, createProvider())

  return () => registration.dispose()
}

function createProvider(): IFileSystemProviderWithFileReadWriteCapability {
  return {
    capabilities: FileSystemProviderCapabilities.FileReadWrite | FileSystemProviderCapabilities.PathCaseSensitive,
    delete: notWritable,
    mkdir: notWritable,
    rename: notWritable,
    watch: noEvent,
    onDidChangeCapabilities: noEvent,
    onDidChangeFile: noEvent,
    readdir: () => Promise.reject(notFound(undefined)),
    async readFile(resource) {
      const content = await readTextFile(resource.fsPath)

      if (content === null) throw notFound(resource)

      return new TextEncoder().encode(content)
    },
    async stat(resource) {
      const metadata = await fileMetadata(resource.fsPath)

      if (!metadata) throw notFound(resource)

      return {
        ctime: metadata.mtime,
        mtime: metadata.mtime,
        size: metadata.size,
        type: metadata.isDirectory ? FileType.Directory : FileType.File
      }
    },
    async writeFile(resource, content) {
      await writeTextFile(resource.fsPath, new TextDecoder().decode(content))
    }
  }
}

function notFound(resource: undefined | URI) {
  const target = resource ? `'${resource.fsPath}'` : ''

  return FileSystemProviderError.create(`无法解析不存在的文件 ${target}`.trim(), FileSystemProviderErrorCode.FileNotFound)
}

function notWritable() {
  return Promise.reject(FileSystemProviderError.create('文件系统是只读的', FileSystemProviderErrorCode.NoPermissions))
}
