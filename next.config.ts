import type { NextConfig } from 'next'

import path from 'node:path'

const isProd = process.env.NODE_ENV === 'production'
const internalHost = process.env.TAURI_DEV_HOST ?? 'localhost'

/**
 * VSCode 源码里有 Node 内置模块的分支，浏览器构建需要把它们替换为空模块
 */
const NODE_BUILTINS = [
  'child_process',
  'crypto',
  'fs',
  'fs/promises',
  'module',
  'net',
  'os',
  'path',
  'stream',
  'tls',
  'url',
  'util',
  'worker_threads'
]

/**
 * 上面的空模块替换只对浏览器生效，服务端构建要保持真的 Node 内置模块（Next 自身运行时也依赖它们）
 */
const NODE_BUILTIN_ALIASES: Record<string, { browser: false }> = Object.fromEntries(
  NODE_BUILTINS.flatMap(name => [[name, { browser: false }] as const, [`node:${name}`, { browser: false }] as const])
)

export default {
  assetPrefix: isProd ? undefined : `http://${internalHost}:3000`,
  output: 'export',
  reactCompiler: true,
  serverExternalPackages: ['monaco-languageclient'],
  devIndicators: {
    position: 'bottom-right'
  },
  images: {
    unoptimized: true
  },
  turbopack: {
    resolveAlias: NODE_BUILTIN_ALIASES,
    rules: {
      '*.css': {
        as: '*.js',
        loaders: [{ loader: path.join(process.cwd(), 'tools', 'monaco-css-loader.cjs') }],
        condition: {
          // monaco 系列包里自带样式的目录，只处理这些
          path: /node_modules[\\/](?:@codingame[\\/]monaco-vscode[^\\/]*|monaco-editor|vscode)[\\/]/
        }
      }
    }
  }
} satisfies NextConfig
