import type { MacroInputEvent } from '../_components/event-row'

import { dedent } from 'es-toolkit'

type MacroRecording = Invoke.MacroRecording

const BUTTONS = new Set(['left', 'middle', 'right'])

/**
 * 把录制的键鼠操作导出成 Python 模板。
 *
 * `self.wait(delay_ms)` 的入参是距上一个 wait 的相对毫秒数，改中间某个等待时长时后面的等待都不用跟着改；
 * 内部仍按累计的绝对时间线排程，操作本身的耗时、（比如后台鼠标按下要等移动生效）不会累积成时间偏差，和 `autotask.cli.macro` 的回放一致。
 * 鼠标按下与抬起也保持成对输出，不做 `click` 合并，按住时长才和回放一致。
 */
export function buildMacroScript(events: MacroInputEvent[], result: MacroRecording) {
  const { height, originX, originY, width } = result.video
  const host = 'self.script'
  const statements: string[] = []
  let lastTime = 0

  for (const event of events) {
    const action = actionOf(event, originX, originY, width, height)

    if (!action) continue

    const timeMs = Math.max(0, Math.round(event.timeMs))
    const delay = Math.max(0, timeMs - lastTime)

    if (delay > 0) {
      statements.push(`self.wait(${delay})`)
    }

    statements.push(action)
    lastTime = Math.max(lastTime, timeMs)
  }

  if (statements.length === 0) {
    statements.push('pass')
  }

  const body = statements.map(statement => `        ${statement}`).join('\n')

  const code = dedent`
    from time import monotonic

    from autotask import BaseScript


    class Macro:
        def __init__(self, script: BaseScript) -> None:
            self.script = script
            self._deadline = 0.0

        def run(self) -> None:
            self._deadline = monotonic()
    ${body}

        def wait(self, delay_ms: int) -> None:
            """等待距上一个 wait 的相对时间（毫秒）。"""
            self._deadline += delay_ms / 1000
            remaining = self._deadline - monotonic()
            if remaining > 0:
                ${host}.sleep(remaining)
  `

  return `${code}\n`
}

function actionOf(event: MacroInputEvent, originX: number, originY: number, width: number, height: number) {
  const host = 'self.script'
  const x = formatNumber(ratio(event.x, originX, width))
  const y = formatNumber(ratio(event.y, originY, height))

  if (event.kind === 'keyDown') {
    return event.key ? `${host}.key_down(${quote(event.key)}, after_sleep=0)` : null
  }

  if (event.kind === 'keyUp') {
    return event.key ? `${host}.key_up(${quote(event.key)}, after_sleep=0)` : null
  }

  if (event.kind === 'mouseDown' || event.kind === 'mouseUp') {
    // 与回放一致：按键名不合法的鼠标事件直接跳过
    if (!event.button || !BUTTONS.has(event.button)) return null

    const action = event.kind === 'mouseDown' ? 'mouse_down' : 'mouse_up'

    return `${host}.${action}(${x}, ${y}, ${quote(event.button)}, after_sleep=0)`
  }

  if (event.kind === 'wheel') {
    const delta = event.wheel ?? 0
    const count = Math.round(-delta / 120) || (delta > 0 ? -1 : 1)

    return `${host}.scroll(${x}, ${y}, ${count}, after_sleep=0)`
  }

  return null
}

function formatNumber(value: number, digits = 5) {
  const rounded = Number(value.toFixed(digits))

  return Number.isInteger(rounded) ? `${rounded}.0` : String(rounded)
}

function quote(value: string) {
  return JSON.stringify(value)
}

function ratio(value: null | number, origin: number, size: number) {
  if (value === null || size <= 0) return 0.5

  return Math.min(Math.max((value - origin) / size, 0), 1)
}
