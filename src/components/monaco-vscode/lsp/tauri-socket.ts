import type { IWebSocket } from 'vscode-ws-jsonrpc'

import { listen, type UnlistenFn } from '@tauri-apps/api/event'

import { sendLsp } from '@/utils/invoke'

export const LSP_MESSAGE_EVENT = 'lsp://message'
export const LSP_STDERR_EVENT = 'lsp://stderr'
export const LSP_ERROR_EVENT = 'lsp://error'
export const LSP_CLOSE_EVENT = 'lsp://close'

interface LspPayload {
  message: string
  server: string
}

/**
 * 把 Tauri 命令/事件包装成 vscode-ws-jsonrpc 需要的 socket 接口
 *
 * 后端同时跑多个语言服务器，事件里带服务器名字，这里按名字过滤。
 */
export class TauriLspSocket implements IWebSocket {
  readonly $type = 'IWebSocket' as const

  private disposed = false

  private readonly unlisteners: Promise<UnlistenFn>[] = []

  constructor(private readonly server: string) {
    // stderr 只是日志：ruff 启动就写 INFO/WARN，若当成传输错误上报，
    // vscode-jsonrpc 会以为连接出错并直接关掉服务器
    this.unlisteners.push(
      this.listen(LSP_STDERR_EVENT, payload => {
        console.warn(`[lsp:${this.server}]`, payload.message)
      })
    )
  }

  dispose() {
    this.disposed = true

    for (const unlistener of this.unlisteners) {
      void unlistener.then(off => off())
    }

    this.unlisteners.length = 0
  }

  onClose(callback: (code: number, reason: string) => void) {
    this.unlisteners.push(
      this.listen(LSP_CLOSE_EVENT, payload => {
        // 主动 dispose 属于正常关闭，用 1000 避免 vscode-ws-jsonrpc 报「socket reconnect」错误
        callback(this.disposed ? 1000 : 0, payload.message)
      })
    )
  }

  onError(callback: (reason: unknown) => void) {
    this.unlisteners.push(this.listen(LSP_ERROR_EVENT, payload => callback(payload.message)))
  }

  onMessage(callback: (data: unknown) => void) {
    this.unlisteners.push(this.listen(LSP_MESSAGE_EVENT, payload => callback(payload.message)))
  }

  send(content: string) {
    void sendLsp(this.server, content).catch(error => console.error('[lsp] send failed', error))
  }

  /**
   * 只处理发给自己这个服务器的事件
   */
  private listen(event: string, callback: (payload: LspPayload) => void) {
    return listen<LspPayload>(event, received => {
      if (received.payload.server !== this.server) return

      callback(received.payload)
    })
  }
}
