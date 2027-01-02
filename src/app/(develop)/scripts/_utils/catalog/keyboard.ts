import type { FunctionCategory } from '../types'

import { KeyboardIcon } from 'lucide-react'

/**
 * 键盘
 */
export const KEYBOARD_CATEGORY: FunctionCategory = {
  icon: KeyboardIcon,
  id: 'keyboard',
  name: '键盘',
  functions: [
    {
      buildCode: 'self.input_text("{text}", after_sleep={afterSleep})',
      description: '向目标窗口后台输入一段文本，支持中文与 emoji',
      id: 'keyboard.input-text',
      keywords: ['input_text', 'type', 'text', '输入', '文本', '后台'],
      name: '输入文本',
      fields: [
        { key: 'text', label: '文本内容', ocr: true, placeholder: '要输入的文字', required: true, type: 'text' },
        { default: 0.1, key: 'afterSleep', label: '输入后等待', min: 0, step: 0.1, type: 'number', unit: '秒' }
      ]
    },
    {
      buildCode: 'self.send_key("{key}", after_sleep={afterSleep})',
      description: '向目标窗口后台发送一个按键或组合键',
      id: 'keyboard.send-key',
      keywords: ['send_key', 'hotkey', 'key', '按键', '快捷键', '后台'],
      name: '按下按键',
      fields: [
        { combo: true, key: 'key', label: '按键', required: true, type: 'key' },
        { default: 0.1, key: 'afterSleep', label: '按键后等待', min: 0, step: 0.1, type: 'number', unit: '秒' }
      ]
    },
    {
      buildCode: 'self.key_{action}("{key}", after_sleep={afterSleep})',
      description: '只按住或只松开按键，用于长按与组合操作',
      id: 'keyboard.hold',
      keywords: ['key_down', 'key_up', 'hold', 'press', 'release', '按住', '松开', '长按'],
      name: '按住 / 松开',
      fields: [
        {
          default: 'down',
          key: 'action',
          label: '动作',
          type: 'select',
          options: [
            { label: '按住', value: 'down' },
            { label: '松开', value: 'up' }
          ]
        },
        { combo: true, key: 'key', label: '按键', required: true, type: 'key' },
        { default: 0.1, key: 'afterSleep', label: '按键后等待', min: 0, step: 0.1, type: 'number', unit: '秒' }
      ]
    }
  ]
}
