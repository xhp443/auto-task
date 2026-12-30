import type { FunctionCategory } from '../types'

import { WorkflowIcon } from 'lucide-react'

/**
 * 流程控制
 */
export const FLOW_CATEGORY: FunctionCategory = {
  icon: WorkflowIcon,
  id: 'flow',
  name: '流程控制',
  functions: [
    {
      buildCode: 'self.sleep({seconds})',
      description: '暂停脚本一段时间',
      fields: [{ default: 1, key: 'seconds', label: '等待时间', min: 0, step: 0.1, type: 'number', unit: '秒' }],
      id: 'flow.sleep',
      keywords: ['sleep', 'wait', 'delay', '等待', '延迟'],
      name: '等待'
    },
    {
      buildCode: 'self.logger.{level}("{message}", notify={notify})',
      description: '按级别写入任务日志，可选发送系统通知',
      id: 'flow.log',
      keywords: ['logger', 'log', 'info', 'warning', 'error', 'debug', '日志', '通知'],
      name: '输出日志',
      fields: [
        {
          default: 'info',
          key: 'level',
          label: '日志级别',
          type: 'select',
          options: [
            { label: '调试', value: 'debug' },
            { label: '信息', value: 'info' },
            { label: '警告', value: 'warning' },
            { label: '错误', value: 'error' },
            { label: '严重', value: 'critical' }
          ]
        },
        { key: 'message', label: '日志内容', placeholder: '要输出的内容', required: true, type: 'text' },
        { key: 'notify', label: '发送系统通知', type: 'boolean' }
      ]
    },
    {
      buildCode: 'self.wait_key("{key}", time_out={timeOut}, after_sleep={afterSleep})',
      description: '等待按键或组合键按下，超时返回 False',
      id: 'flow.wait-key',
      keywords: ['wait_key', 'key', 'hotkey', '等待', '按键', '快捷键'],
      name: '等待按键按下',
      fields: [
        { combo: true, key: 'key', label: '快捷键', required: true, type: 'key' },
        { default: 10, description: '0 表示无限等待', key: 'timeOut', label: '超时时间', min: 0, step: 1, type: 'number', unit: '秒' },
        { default: 0.1, key: 'afterSleep', label: '按下后等待', min: 0, step: 0.1, type: 'number', unit: '秒' }
      ]
    },
    {
      buildCode: 'self.wait_until(lambda: {condition}, time_out={timeOut})',
      description: '反复执行条件表达式直到返回 True',
      id: 'flow.wait-until',
      keywords: ['wait_until', 'condition', '等待条件'],
      name: '等待条件成立',
      fields: [
        { default: 'True', key: 'condition', label: '条件表达式', placeholder: '例如：box is not None', type: 'text' },
        { default: 10, description: '0 表示无限等待', key: 'timeOut', label: '超时时间', min: 0, step: 1, type: 'number', unit: '秒' }
      ]
    },
    {
      buildCode: '{assign} = self.start_process(lambda: {body})',
      description: '在独立子进程中后台执行回调，返回可随时强制停止的句柄；停止任务时子进程一并结束',
      id: 'flow.start-process',
      keywords: ['start_process', 'process', 'subprocess', 'lambda', '进程', '子进程', '后台'],
      name: '子进程',
      fields: [
        { key: 'body', label: '执行代码', placeholder: '例如：self.combat.run()', required: true, type: 'text' },
        { default: 'process', key: 'assign', label: '保存到变量', required: true, type: 'text' }
      ]
    }
  ]
}
