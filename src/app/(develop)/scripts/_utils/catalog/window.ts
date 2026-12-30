import type { FunctionCategory } from '../types'

import { AppWindowIcon } from 'lucide-react'

import { assignField } from './_shared'

/**
 * 窗口
 */
export const WINDOW_CATEGORY: FunctionCategory = {
  icon: AppWindowIcon,
  id: 'window',
  name: '窗口',
  functions: [
    {
      buildCode: '{assign} = self.find_window("{text}", regex={regex})',
      description: '按标题查找第一个匹配的窗口，找不到返回 None',
      id: 'window.find',
      keywords: ['find_window', 'window', 'handle', 'hWnd', '窗口', '句柄', '查找'],
      name: '查找窗口',
      fields: [
        { key: 'text', label: '标题文本', placeholder: '例如：记事本', required: true, type: 'text' },
        { key: 'regex', label: '使用正则', type: 'boolean' },
        { default: 'window', key: 'assign', label: '保存到变量', required: true, type: 'text' }
      ]
    },
    {
      buildCode: '{assign} = self.find_windows("{text}", regex={regex})',
      description: '按标题查找所有匹配的窗口',
      id: 'window.find-all',
      keywords: ['find_windows', 'window', '窗口', '句柄', '全部'],
      name: '查找全部窗口',
      fields: [
        { key: 'text', label: '标题文本', placeholder: '例如：Chrome', required: true, type: 'text' },
        { key: 'regex', label: '使用正则', type: 'boolean' },
        { default: 'windows', key: 'assign', label: '保存到变量', required: true, type: 'text' }
      ]
    },
    {
      buildCode: '{assign}self.wait_window("{text}", regex={regex}, time_out={timeOut})',
      description: '等待窗口出现，超时返回 None',
      id: 'window.wait',
      keywords: ['wait_window', 'wait', 'window', '窗口', '等待'],
      name: '等待窗口',
      fields: [
        { key: 'text', label: '标题文本', placeholder: '例如：记事本', required: true, type: 'text' },
        { key: 'regex', label: '使用正则', type: 'boolean' },
        { default: 10, description: '0 表示无限等待', key: 'timeOut', label: '超时时间', min: 0, step: 1, type: 'number', unit: '秒' },
        assignField('window')
      ]
    }
  ]
}
