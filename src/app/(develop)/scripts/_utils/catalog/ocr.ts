import type { FunctionCategory } from '../types'

import { ScanTextIcon } from 'lucide-react'

import { REGION_FIELD } from './_shared'

/**
 * 文字识别
 */
export const OCR_CATEGORY: FunctionCategory = {
  icon: ScanTextIcon,
  id: 'ocr',
  name: '文字识别',
  functions: [
    {
      buildCode: '{assign} = self.ocr(region={region})',
      description: '识别区域内的全部文字及对应坐标，默认识别整个窗口',
      fields: [REGION_FIELD, { default: 'texts', key: 'assign', label: '保存到变量', type: 'text' }],
      id: 'vision.ocr',
      keywords: ['ocr', 'text', '文字', '识别'],
      name: '文字识别'
    },
    {
      buildCode: '{assign} = self.ocr("{match}", threshold={threshold}, region={region})',
      description: '识别区域内的文字，按正则表达式返回匹配的文字及对应坐标',
      id: 'vision.ocr-match',
      keywords: ['ocr', 'match', '文字', '匹配文本', '正则'],
      name: '文字匹配',
      fields: [
        {
          description: '支持正则表达式，忽略大小写',
          key: 'match',
          label: '匹配文字',
          placeholder: '例如：确定|取消',
          required: true,
          type: 'text'
        },
        { default: 0.8, key: 'threshold', label: '置信度', max: 1, min: 0, step: 0.01, type: 'number' },
        REGION_FIELD,
        { default: 'texts', key: 'assign', label: '保存到变量', type: 'text' }
      ]
    },
    {
      buildCode: '{assign} = self.wait_text("{match}", threshold={threshold}, region={region}, time_out={timeOut})',
      description: '轮询画面直到出现正则匹配的文字，返回 Text 或 None',
      id: 'vision.wait-text',
      keywords: ['wait_text', 'ocr', '文字', '等待', '正则'],
      name: '文字等待出现',
      fields: [
        {
          description: '支持正则表达式，忽略大小写',
          key: 'match',
          label: '匹配文字',
          placeholder: '例如：确定|取消',
          required: true,
          type: 'text'
        },
        { default: 0.8, key: 'threshold', label: '置信度', max: 1, min: 0, step: 0.01, type: 'number' },
        REGION_FIELD,
        { default: 10, description: '0 表示无限等待', key: 'timeOut', label: '超时时间', min: 0, step: 1, type: 'number', unit: '秒' },
        { default: 'text', key: 'assign', label: '保存到变量', type: 'text' }
      ]
    },
    {
      buildCode: 'self.wait_click_text("{match}", threshold={threshold}, region={region}, time_out={timeOut}, after_sleep={afterSleep})',
      description: '等待正则匹配的文字出现并点击它',
      id: 'vision.wait-click-text',
      keywords: ['wait_click_text', 'ocr', '文字', '等待', '点击', '正则'],
      name: '文字等待并点击',
      fields: [
        {
          description: '支持正则表达式，忽略大小写',
          key: 'match',
          label: '匹配文字',
          placeholder: '例如：确定|取消',
          required: true,
          type: 'text'
        },
        { default: 0.8, key: 'threshold', label: '置信度', max: 1, min: 0, step: 0.01, type: 'number' },
        REGION_FIELD,
        { default: 10, description: '0 表示无限等待', key: 'timeOut', label: '超时时间', min: 0, step: 1, type: 'number', unit: '秒' },
        { default: 0.1, key: 'afterSleep', label: '点击后等待', min: 0, step: 0.1, type: 'number', unit: '秒' }
      ]
    }
  ]
}
