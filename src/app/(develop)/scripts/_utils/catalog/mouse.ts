import type { FunctionCategory } from '../types'

import { MousePointerClickIcon } from 'lucide-react'

const BUTTONS = [
  { label: '左键', value: 'left' },
  { label: '右键', value: 'right' },
  { label: '中键', value: 'middle' }
] as const

/**
 * 鼠标
 */
export const MOUSE_CATEGORY: FunctionCategory = {
  icon: MousePointerClickIcon,
  id: 'mouse',
  name: '鼠标',
  functions: [
    {
      buildCode: 'self.click({point_x}, {point_y}, button="{button}", after_sleep={afterSleep})',
      description: '在指定坐标点击鼠标（按下并抬起）',
      id: 'mouse.click',
      keywords: ['click', 'right_click', 'middle_click', '点击', '右键'],
      name: '鼠标点击',
      fields: [
        { default: 'left', key: 'button', label: '按键', options: BUTTONS, type: 'select' },
        { key: 'point', label: '坐标（比例 0~1）', required: true, type: 'point' },
        { default: 0.1, key: 'afterSleep', label: '点击后等待', min: 0, step: 0.1, type: 'number', unit: '秒' }
      ]
    },
    {
      buildCode: 'self.mouse_{action}({point_x}, {point_y}, button="{button}", after_sleep={afterSleep})',
      description: '只按下或只抬起按键，配合「移动鼠标」可实现按住拖拽',
      id: 'mouse.press',
      keywords: ['mouse_down', 'mouse_up', 'press', 'release', '按下', '抬起', '拖拽'],
      name: '按下 / 抬起',
      fields: [
        [
          {
            default: 'down',
            key: 'action',
            label: '动作',
            type: 'select',
            options: [
              { label: '按下', value: 'down' },
              { label: '抬起', value: 'up' }
            ]
          },
          { default: 'left', key: 'button', label: '按键', options: BUTTONS, type: 'select' }
        ],
        { key: 'point', label: '坐标（比例 0~1）', required: true, type: 'point' },
        { default: 0.1, key: 'afterSleep', label: '按键后等待', min: 0, step: 0.1, type: 'number', unit: '秒' }
      ]
    },
    {
      buildCode: 'self.move_to({point_x}, {point_y}, duration={duration}, after_sleep={afterSleep})',
      description: '把鼠标移动到指定坐标，不按键',
      id: 'mouse.move',
      keywords: ['move_to', 'move', 'hover', '移动', '悬停'],
      name: '移动鼠标',
      fields: [
        { key: 'point', label: '坐标（比例 0~1）', required: true, type: 'point' },
        { default: 0, key: 'duration', label: '移动时长', min: 0, step: 0.1, type: 'number', unit: '秒' },
        { default: 0.1, key: 'afterSleep', label: '移动后等待', min: 0, step: 0.1, type: 'number', unit: '秒' }
      ]
    },
    {
      buildCode: 'self.swipe({from_x}, {from_y}, {to_x}, {to_y}, duration={duration}, after_sleep={afterSleep})',
      description: '从起点滑动到终点',
      id: 'mouse.swipe',
      keywords: ['swipe', 'drag', '滑动', '拖拽'],
      name: '滑动 / 拖拽',
      fields: [
        { key: 'from', label: '起点坐标（比例 0~1）', required: true, type: 'point' },
        { key: 'to', label: '终点坐标（比例 0~1）', required: true, type: 'point' },
        { default: 0.5, key: 'duration', label: '滑动时长', min: 0, step: 0.1, type: 'number', unit: '秒' },
        { default: 0.1, key: 'afterSleep', label: '滑动后等待', min: 0, step: 0.1, type: 'number', unit: '秒' }
      ]
    },
    {
      buildCode: 'self.scroll({point_x}, {point_y}, {count}, after_sleep={afterSleep})',
      description: '在指定坐标滚动滚轮',
      id: 'mouse.scroll',
      keywords: ['scroll', 'wheel', '滚轮', '滚动'],
      name: '鼠标滚轮',
      fields: [
        { key: 'point', label: '坐标（比例 0~1）', required: true, type: 'point' },
        { default: 1, description: '正数向下，负数向上', integer: true, key: 'count', label: '滚动格数', step: 1, type: 'number' },
        { default: 0.1, key: 'afterSleep', label: '滚动后等待', min: 0, step: 0.1, type: 'number', unit: '秒' }
      ]
    }
  ]
}
