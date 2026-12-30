import type { TextField } from '../../_components/fields/types'
import type { FunctionCategory } from '../types'

import { ImageIcon } from 'lucide-react'

import { assignField, REGION_FIELD } from './_shared'

const IMAGES_VAR_FIELD: TextField = {
  default: 'self.images',
  description: '传入“选择图片”初始化后的变量',
  key: 'images',
  label: '图片变量',
  required: true,
  type: 'text'
}

/**
 * 图片匹配
 */
export const IMAGE_CATEGORY: FunctionCategory = {
  icon: ImageIcon,
  id: 'image',
  name: '图片匹配',
  functions: [
    {
      buildCode: '{assign} = self.load_images({paths})',
      description: '选择多张模板图片或文件夹并提前加载预处理',
      id: 'vision.load-images',
      keywords: ['load_images', 'template', '图片', '模板', '初始化'],
      name: '加载图片',
      fields: [
        {
          description: '可多选图片，也可以选择文件夹；文件夹会加载其中的全部图片',
          key: 'paths',
          label: '模板图片 / 文件夹',
          required: true,
          type: 'image'
        },
        {
          default: 'self.images',
          description: '之后把该变量传给图片匹配函数',
          key: 'assign',
          label: '保存到变量',
          required: true,
          type: 'text'
        }
      ]
    },
    {
      buildCode: '{assign} = self.find_image({images}, threshold={threshold}, region={region})',
      description: '用模板图片查找所有匹配项，按相似度降序返回',
      id: 'vision.find-image',
      keywords: ['find_image', 'template', 'image', '模板', '图片匹配', '找图'],
      name: '图片查找目标',
      fields: [
        IMAGES_VAR_FIELD,
        { default: 0.8, key: 'threshold', label: '相似度', max: 1, min: 0, step: 0.01, type: 'number' },
        REGION_FIELD,
        { default: 'boxes', description: 'Box 列表，按相似度降序', key: 'assign', label: '保存到变量', required: true, type: 'text' }
      ]
    },
    {
      buildCode: '{assign}self.wait_image({images}, threshold={threshold}, region={region}, time_out={timeOut})',
      description: '轮询画面直到目标出现',
      id: 'vision.wait-image',
      keywords: ['wait_image', 'template', 'image', '等待', '找图'],
      name: '图片等待目标出现',
      fields: [
        IMAGES_VAR_FIELD,
        { default: 0.8, key: 'threshold', label: '相似度', max: 1, min: 0, step: 0.01, type: 'number' },
        REGION_FIELD,
        { default: 10, description: '0 表示无限等待', key: 'timeOut', label: '超时时间', min: 0, step: 1, type: 'number', unit: '秒' },
        assignField('image_box')
      ]
    },
    {
      buildCode: 'self.wait_click_image({images}, threshold={threshold}, region={region}, time_out={timeOut}, after_sleep={afterSleep})',
      description: '等待目标出现并点击它',
      id: 'vision.wait-click-image',
      keywords: ['wait_click_image', 'template', 'image', '等待', '点击'],
      name: '图片等待目标并点击',
      fields: [
        IMAGES_VAR_FIELD,
        { default: 0.8, key: 'threshold', label: '相似度', max: 1, min: 0, step: 0.01, type: 'number' },
        REGION_FIELD,
        { default: 10, description: '0 表示无限等待', key: 'timeOut', label: '超时时间', min: 0, step: 1, type: 'number', unit: '秒' },
        { default: 0.1, key: 'afterSleep', label: '点击后等待', min: 0, step: 0.1, type: 'number', unit: '秒' }
      ]
    }
  ]
}
