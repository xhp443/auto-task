import type { MonacoVscode } from '../init'
import type { languages } from 'monaco-editor'
import type { MonacoLanguageClient } from 'monaco-languageclient'

import { noop } from 'es-toolkit'

interface SemanticTokensLegend {
  tokenModifiers: string[]
  tokenTypes: string[]
}

interface SemanticTokensProviderCapability {
  full?: boolean | object
  legend: SemanticTokensLegend
  range?: boolean | object
}

interface SemanticTokensResult {
  data: number[]
  resultId?: string
}

/**
 * 把 LSP 的 semanticTokens 接成 Monaco 的 provider
 */
export function registerSemanticTokensBridge(monaco: MonacoVscode, client: MonacoLanguageClient, language: string) {
  const capability = client.initializeResult?.capabilities.semanticTokensProvider

  if (!capability || typeof capability !== 'object') return noop

  const { full, legend } = capability as SemanticTokensProviderCapability

  if (!full || !legend) return noop

  const provider: languages.DocumentSemanticTokensProvider = {
    releaseDocumentSemanticTokens: noop,
    getLegend: () => legend,
    provideDocumentSemanticTokens: async model => {
      try {
        const result = await client.sendRequest<null | SemanticTokensResult>('textDocument/semanticTokens/full', {
          textDocument: { uri: model.uri.toString() }
        })

        return { data: new Uint32Array(result?.data ?? []), resultId: result?.resultId }
      } catch {
        return { data: new Uint32Array(0) }
      }
    }
  }

  const registration = monaco.languages.registerDocumentSemanticTokensProvider(language, provider)

  return () => registration.dispose()
}
