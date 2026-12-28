import type { ColorField, NumberField } from '../../_components/fields/types'
import type { FunctionCategory } from '../types'

import z from 'zod'

import { PipetteIcon } from 'lucide-react'

import { alignPickedValue } from '../number'
import { REGION_FIELD } from './_shared'

const POINT_REGION_SIZE = 0.00001

const COLOR_FIELD: ColorField = {
  default: [255, 0, 0],
  description: '要查找的 RGB 颜色；识别颜色后自动填充识别区域',
  key: 'color',
  label: '目标颜色（RGB）',
  pick: true,
  required: true,
  type: 'color',
  codeTemplate(value) {
    const channels: readonly unknown[] = Array.isArray(value) ? value : []
    const [red, green, blue] = [0, 1, 2].map(index => z.number().catch(0).parse(channels[index]))

    return `(${red}, ${green}, ${blue})`
  },
  onPick(result) {
    if (result.imageWidth <= 0 || result.imageHeight <= 0) return

    const imageX = Math.min(Math.max(result.x - result.originX, 0), result.imageWidth - 1)
    const imageY = Math.min(Math.max(result.y - result.originY, 0), result.imageHeight - 1)
    const x = Math.min(alignPickedValue(imageX, result.imageWidth), 1 - POINT_REGION_SIZE)
    const y = Math.min(alignPickedValue(imageY, result.imageHeight), 1 - POINT_REGION_SIZE)

    return {
      [REGION_FIELD.key]: [Math.max(x, 0), Math.max(y, 0), POINT_REGION_SIZE, POINT_REGION_SIZE]
    }
  }
}

const COLOR_THRESHOLD_SCHEMA = z.preprocess(
  value => (typeof value === 'string' && value.trim() === '' ? 1 : value),
  z.coerce.number().min(0).max(1).catch(1)
)

const COLOR_THRESHOLD_FIELD: NumberField = {
  default: 1,
  description: '颜色的相似度，1 表示每个通道完全相同',
  key: 'threshold',
  label: '颜色相似度',
  max: 1,
  min: 0,
  step: 0.01,
  type: 'number',
  codeTemplate(value) {
    return `threshold=${COLOR_THRESHOLD_SCHEMA.parse(value)}, `
  }
}

/**
 * 颜色识别
 */
export const COLOR_CATEGORY: FunctionCategory = {
  icon: PipetteIcon,
  id: 'color',
  name: '颜色识别',
  functions: [
    {
      buildCode: '{assign} = self.find_color({color}, {threshold}region={region})',
      description: '查找区域内符合颜色的所有色块，按面积从大到小返回 Box 列表',
      id: 'vision.find-color',
      keywords: ['find_color', 'color', '颜色', '找色', '识色', 'rgb'],
      name: '颜色匹配',
      fields: [
        COLOR_FIELD,
        COLOR_THRESHOLD_FIELD,
        REGION_FIELD,
        { default: 'color_boxes', description: 'Box 列表，按面积从大到小', key: 'assign', label: '保存到变量', type: 'text' }
      ]
    },
    {
      buildCode: '{assign} = self.wait_color({color}, {threshold}region={region}, time_out={timeOut})',
      description: '轮询画面直到出现符合颜色的色块，返回 Box 或 None',
      id: 'vision.wait-color',
      keywords: ['wait_color', 'color', '颜色', '等待', '找色'],
      name: '颜色等待出现',
      fields: [
        COLOR_FIELD,
        COLOR_THRESHOLD_FIELD,
        REGION_FIELD,
        { default: 10, description: '0 表示无限等待', key: 'timeOut', label: '超时时间', min: 0, step: 1, type: 'number', unit: '秒' },
        { default: 'color_box', key: 'assign', label: '保存到变量', type: 'text' }
      ]
    },
    {
      buildCode: 'self.wait_click_color({color}, {threshold}region={region}, time_out={timeOut}, after_sleep={afterSleep})',
      description: '等待符合颜色的色块出现并点击它',
      id: 'vision.wait-click-color',
      keywords: ['wait_click_color', 'color', '颜色', '等待', '点击', '找色'],
      name: '颜色等待并点击',
      fields: [
        COLOR_FIELD,
        COLOR_THRESHOLD_FIELD,
        REGION_FIELD,
        { default: 10, description: '0 表示无限等待', key: 'timeOut', label: '超时时间', min: 0, step: 1, type: 'number', unit: '秒' },
        { default: 0.1, key: 'afterSleep', label: '点击后等待', min: 0, step: 0.1, type: 'number', unit: '秒' }
      ]
    }
  ]
}
