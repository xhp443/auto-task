import type { editor } from 'monaco-editor'

/**
 * 把代码插到光标处（有选区则替换）
 *
 * 光标停在行首缩进里时，插入点顺移到缩进之后，插入的语句自动与当前行对齐。
 */
export function insertCodeAtCursor(editor: editor.IStandaloneCodeEditor, code: string) {
  const selection = editor.getSelection()
  const model = editor.getModel()

  if (!selection || !model) return

  const indent = /^[ \t]*/.exec(model.getLineContent(selection.startLineNumber))?.[0] ?? ''
  const collapsed = selection.startLineNumber === selection.endLineNumber && selection.startColumn === selection.endColumn

  const range =
    collapsed && selection.startColumn <= indent.length + 1
      ? {
          endColumn: indent.length + 1,
          endLineNumber: selection.startLineNumber,
          startColumn: indent.length + 1,
          startLineNumber: selection.startLineNumber
        }
      : selection

  // 前后各一个 undo stop，让 Ctrl+Z 整段撤回
  editor.pushUndoStop()
  editor.executeEdits('insert-script-template', [{ forceMoveMarkers: true, range, text: code }])
  editor.pushUndoStop()

  const lines = code.split(/\r\n|\r|\n/)
  const lastLine = lines[lines.length - 1]
  const endPosition =
    lines.length === 1
      ? { column: range.startColumn + lastLine.length, lineNumber: range.startLineNumber }
      : { column: lastLine.length + 1, lineNumber: range.startLineNumber + lines.length - 1 }

  // 光标停在插入代码之后，并重新聚焦编辑器
  editor.setPosition(endPosition)
  editor.focus()
}

/**
 * 用模板内容重置编辑器
 *
 * `setValue` 走的是 model flush：装饰器树整个重建，但 inlay hints 控制器还留着旧记录的索引，
 * 之后鼠标扫过那些行时旧记录会被重新画出来，表现为每重置一次多一层参数名提示。
 * 关掉再打开 inlay hints 会触发控制器整体重建，索引和装饰器一起刷新。
 */
export function resetEditor(editor: editor.IStandaloneCodeEditor, content: string) {
  if (!editor.getModel()) return

  editor.updateOptions({ inlayHints: { enabled: 'off' } })
  editor.setValue(content)
  editor.updateOptions({ inlayHints: { enabled: 'on' } })
}
