/**
 * 可用主题，`id` 必须与 VSCode 主题清单里的 id 完全一致。
 *
 * 注意不是文件名（`dark_plus.json`）也不是 kebab 写法（`dark-plus`），
 * 写错时 `setTheme` 会静默回退，表现为「换了没效果」。
 */
export const EDITOR_THEMES = [
  { id: 'Dark+', label: 'Dark+（暗色）' },
  { id: 'Light+', label: 'Light+（亮色）' },
  { id: 'Dark Modern', label: 'Dark Modern（暗色）' },
  { id: 'Light Modern', label: 'Light Modern（亮色）' },
  { id: 'Dark 2026', label: 'Dark 2026（暗色）' },
  { id: 'Light 2026', label: 'Light 2026（亮色）' },
  { id: 'Visual Studio Dark', label: 'Visual Studio Dark' },
  { id: 'Visual Studio Light', label: 'Visual Studio Light' },
  { id: 'Default High Contrast', label: '高对比度（暗色）' },
  { id: 'Default High Contrast Light', label: '高对比度（亮色）' },
  // Monaco 内置主题，不依赖主题扩展
  { id: 'vs-dark', label: 'Monaco Dark' },
  { id: 'vs', label: 'Monaco Light' },
  { id: 'hc-black', label: 'Monaco 高对比度（暗色）' },
  { id: 'hc-light', label: 'Monaco 高对比度（亮色）' }
] as const

export type EditorThemeId = (typeof EDITOR_THEMES)[number]['id']

/** 默认 [暗色主题, 亮色主题] */
export const DEFAULT_THEMES: [EditorThemeId, EditorThemeId] = ['Dark 2026', 'Light 2026']

/**
 * 应用编辑器主题，等到主题真正生效后再返回
 *
 * 主题服务的 `setTheme` 是异步的：先加载主题清单，再延迟读取主题 JSON 应用。\
 * 编辑器如果在主题生效前创建，首帧会用默认配色渲染，主题到位后再刷一遍，表现为闪烁。
 */
export async function applyEditorTheme(theme: EditorThemeId) {
  const { ConfigurationTarget, getService, IWorkbenchThemeService } = await import('@codingame/monaco-vscode-api')

  const themeService = await getService(IWorkbenchThemeService)
  const colorTheme = (await themeService.getColorThemes()).find(item => item.settingsId === theme) ?? theme

  await themeService.setColorTheme(colorTheme, ConfigurationTarget.MEMORY)
}
