import type { MonacoLanguageClient } from 'monaco-languageclient'
import type { Uri } from 'vscode'
import type { ErrorAction } from 'vscode-languageclient/browser'
import type { CloseAction } from 'vscode-languageclient/browser'

import { noop } from 'es-toolkit'

import { startLsp } from '@/utils/invoke'
import { isTauriRuntime } from '@/utils/tauri'

import { completionMiddleware } from './completion'
import { getProjectRoot, getWorkspaceRoot } from './project-root'
import { TauriLspSocket } from './tauri-socket'

/**
 * 后端的语言服务器名字，与 `python_env::langserver_command` 对应
 */
export type LspServer = 'python' | 'ruff'

interface ServerInfo {
  /** 界面上与日志里用的名字 */
  label: string
  /** 语言客户端名字 */
  name: string
}

const SERVERS: Record<LspServer, ServerInfo> = {
  python: { label: 'basedpyright', name: 'Python Language Server' },
  ruff: { label: 'ruff', name: 'Ruff Language Server' }
}

const clients = new Map<LspServer, Promise<MonacoLanguageClient>>()

/**
 * 启动语言服务器并建立 LSP 连接，每个服务器全应用只启动一次
 *
 * 两个服务器分工与 VSCode 里一致：
 * - `python`（basedpyright）：补全、类型诊断、语义高亮
 * - `ruff`：lint 诊断（I001 导入排序、F401 未使用导入等）与对应修复
 */
export function ensureLanguageClient(server: LspServer, toFileUri: (path: string) => Uri) {
  let client = clients.get(server)

  if (!client) {
    client = start(server, toFileUri)

    // 启动失败时清掉缓存，下次还能重试
    client.catch(() => clients.delete(server))
    clients.set(server, client)
  }

  return client
}

/**
 * basedpyright：补全、类型诊断与语义高亮
 */
export function ensurePythonLanguageClient(toFileUri: (path: string) => Uri) {
  return ensureLanguageClient('python', toFileUri)
}

/**
 * ruff：lint 诊断与修复
 */
export function ensureRuffLanguageClient(toFileUri: (path: string) => Uri) {
  return ensureLanguageClient('ruff', toFileUri)
}

/**
 * 停止全部语言服务器
 */
export function stopLanguageClients() {
  const active = [...clients.values()]

  clients.clear()

  for (const client of active) {
    void client.then(instance => instance.stop()).catch(noop)
  }
}

/**
 * 创建 LSP 套接字
 */
async function createSocket(server: LspServer, root: string) {
  if (!isTauriRuntime()) {
    throw new Error('Python 语言服务器需要在 Tauri 桌面环境运行')
  }

  const socket = new TauriLspSocket(server)

  try {
    await startLsp(server, root)
  } catch (error) {
    socket.dispose()

    throw new Error(`无法启动 ${SERVERS[server].label} 语言服务器\n${String(error)}`, { cause: error })
  }

  return socket
}

async function start(server: LspServer, toFileUri: (path: string) => Uri) {
  const [{ MonacoLanguageClient: Client }, { WebSocketMessageReader, WebSocketMessageWriter }] = await Promise.all([
    import('monaco-languageclient'),
    import('vscode-ws-jsonrpc')
  ])

  const root = await getProjectRoot()
  const workspace = await getWorkspaceRoot()
  const socket = await createSocket(server, root)
  const info = SERVERS[server]

  const client = new Client({
    name: info.name,
    clientOptions: {
      documentSelector: ['python'],
      middleware: completionMiddleware,
      workspaceFolder: { index: 0, name: 'project', uri: toFileUri(workspace) },
      errorHandler: {
        closed: () => ({
          action: 1 satisfies CloseAction.DoNotRestart
        }),
        error: (error, _message, count) => {
          console.error(`[lsp:${server}] 连接出错（第 ${count ?? 0} 次）`, error)

          return {
            action: 1 satisfies ErrorAction.Continue
          }
        }
      }
    },
    messageTransports: {
      reader: new WebSocketMessageReader(socket),
      writer: new WebSocketMessageWriter(socket)
    }
  })

  await client.start()

  return client
}
