import type { BooleanField, TextField, WindowField } from '../../_components/fields/types'
import type { FunctionCategory } from '../types'

import { AppWindowIcon } from 'lucide-react'

import { assignField, separatorField } from './_shared'

const TITLE_FIELD: WindowField = {
  key: 'text',
  label: '标题文本',
  placeholder: '例如：记事本',
  required: true,
  type: 'window'
}

const CLASS_NAME_FIELD: TextField = {
  description: '精确匹配窗口类名，留空表示不限制',
  key: 'className',
  label: '窗口类名',
  placeholder: '例如：Notepad',
  type: 'text',
  formatCode(value) {
    const className = typeof value === 'string' ? value.trim() : ''

    return className ? `, class_name=${JSON.stringify(className)}` : ''
  }
}

const REGEX_FIELD: BooleanField = {
  key: 'regex',
  label: '使用正则',
  type: 'boolean',
  formatCode(value) {
    return value === true ? ', regex=True' : ''
  }
}

const CASE_SENSITIVE_FIELD: BooleanField = {
  key: 'caseSensitive',
  label: '区分大小写',
  type: 'boolean',
  formatCode(value) {
    return value ? ', case_sensitive=True' : ''
  }
}

const VISIBLE_ONLY_FIELD: BooleanField = {
  default: true,
  key: 'visibleOnly',
  label: '只查找可见窗口',
  type: 'boolean',
  formatCode(value) {
    return value === false ? ', visible_only=False' : ''
  }
}

const FIELD_GROUP = [separatorField(), CLASS_NAME_FIELD, REGEX_FIELD, CASE_SENSITIVE_FIELD, VISIBLE_ONLY_FIELD]

/**
 * 窗口
 */
export const WINDOW_CATEGORY: FunctionCategory = {
  icon: AppWindowIcon,
  id: 'window',
  name: '窗口',
  functions: [
    {
      buildCode: '{assign} = self.find_window("{text}"{className}{regex}{caseSensitive}{visibleOnly})',
      description: '按标题查找第一个匹配的窗口，找不到返回 None',
      fields: [TITLE_FIELD, { default: 'window', key: 'assign', label: '保存到变量', required: true, type: 'text' }, ...FIELD_GROUP],
      id: 'window.find',
      keywords: ['find_window', 'window', 'handle', 'hWnd', '窗口', '句柄', '查找'],
      name: '查找窗口'
    },
    {
      buildCode: '{assign} = self.find_windows("{text}"{className}{regex}{caseSensitive}{visibleOnly})',
      description: '按标题查找所有匹配的窗口',
      fields: [TITLE_FIELD, { default: 'windows', key: 'assign', label: '保存到变量', required: true, type: 'text' }, ...FIELD_GROUP],
      id: 'window.find-all',
      keywords: ['find_windows', 'window', '窗口', '句柄', '全部'],
      name: '查找全部窗口'
    },
    {
      buildCode: '{assign}self.wait_window("{text}"{className}{regex}{caseSensitive}{visibleOnly}, time_out={timeOut})',
      description: '等待窗口出现，超时返回 None',
      id: 'window.wait',
      keywords: ['wait_window', 'wait', 'window', '窗口', '等待'],
      name: '等待窗口',
      fields: [
        TITLE_FIELD,
        { default: 10, description: '0 表示无限等待', key: 'timeOut', label: '超时时间', min: 0, step: 1, type: 'number', unit: '秒' },
        assignField('window'),
        ...FIELD_GROUP
      ]
    },
    {
      buildCode: '{assign}WindowQuery("{text}"{className}{regex}{caseSensitive}{visibleOnly})',
      description: '构造窗口查找条件 WindowQuery，可作为任务的默认窗口，或调用 find_window / find_windows',
      fields: [TITLE_FIELD, assignField('query', '留空时只插入 WindowQuery 表达式'), ...FIELD_GROUP],
      id: 'window.query',
      keywords: ['WindowQuery', 'window', 'query', '窗口', '查找条件', '默认窗口'],
      name: '窗口查询条件'
    }
  ]
}
