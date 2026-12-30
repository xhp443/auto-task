import type { Settings } from '@/utils/settings'

import { LinkIcon } from 'lucide-react'

import { Field, FieldContent, FieldDescription, FieldLabel, FieldTitle } from '@/components/ui/field'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { openExternal } from '@/utils/tauri'

const G_HUB_URL = 'https://support.logi.com/hc/zh-cn/articles/45145579008279-Logitech-G-HUB'

interface MethodOption<Value extends string> {
  description: React.ReactNode
  title: string
  value: Value
}

const INPUT_OPTIONS: readonly MethodOption<Invoke.InputMethod>[] = [
  { description: '向窗口投递按键消息，窗口不必在前台，兼容大多数程序', title: 'PostMessage', value: 'post_message' },
  { description: '注入真实按键事件，会把窗口切到前台，兼容游戏与 DirectInput', title: 'SendInput', value: 'send_input' },
  {
    title: 'G HUB 驱动',
    value: 'lghub',
    description: (
      <>
        通过罗技 G HUB 虚拟总线驱动注入，事件与真实硬件一致；需要安装并运行{' '}
        <a
          className="inline-flex items-center gap-1 link! text-primary no-underline! transition-none!"
          href={G_HUB_URL}
          rel="noreferrer"
          tabIndex={-1}
          target="_blank"
          onClick={event => {
            event.preventDefault()
            event.stopPropagation()
            void openExternal(G_HUB_URL)
          }}
        >
          <LinkIcon className="size-[1cap]" /> G HUB
        </a>
      </>
    )
  }
]

const CAPTURE_OPTIONS: readonly MethodOption<Invoke.CaptureMethod>[] = [
  { description: '捕获目标窗口客户区，窗口被遮挡也能截，HDR 画面按系统 SDR 亮度还原', title: 'WGC', value: 'wgc' },
  { description: '桌面复制，抓目标窗口所在显示器，速度最快，HDR 画面按系统 SDR 亮度还原', title: 'DXGI', value: 'dxgi' }
]

interface MethodProps {
  disabled?: boolean
  settings: Settings
  onChange: (patch: Partial<Settings>) => void
}

export function Method({ disabled, settings, onChange }: MethodProps) {
  return (
    <>
      <Field>
        <FieldTitle>交互方式</FieldTitle>
        <RadioGroup
          disabled={disabled}
          value={settings.inputMethod}
          onValueChange={(value: Invoke.InputMethod) => {
            onChange({ inputMethod: value })
          }}
        >
          {INPUT_OPTIONS.map(option => (
            <MethodRadio key={option.value} id={`input-${option.value}`} option={option} />
          ))}
        </RadioGroup>
        <FieldDescription>鼠标与键盘的触发方式，保存脚本运行时生效</FieldDescription>
      </Field>
      <Field>
        <FieldTitle>截图方式</FieldTitle>
        <RadioGroup
          disabled={disabled}
          value={settings.captureMethod}
          onValueChange={(value: Invoke.CaptureMethod) => {
            onChange({ captureMethod: value })
          }}
        >
          {CAPTURE_OPTIONS.map(option => (
            <MethodRadio key={option.value} id={`capture-${option.value}`} option={option} />
          ))}
        </RadioGroup>
        <FieldDescription>识别与截图时抓取画面的方式</FieldDescription>
      </Field>
    </>
  )
}

function MethodRadio<Value extends string>({ id, option }: { id: string; option: MethodOption<Value> }) {
  return (
    <FieldLabel htmlFor={id}>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldTitle>{option.title}</FieldTitle>
          <FieldDescription className="text-pretty!">{option.description}</FieldDescription>
        </FieldContent>
        <RadioGroupItem id={id} value={option.value} />
      </Field>
    </FieldLabel>
  )
}
