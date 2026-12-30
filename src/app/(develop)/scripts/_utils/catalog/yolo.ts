import type { TextField } from '../../_components/fields/types'
import type { FunctionCategory } from '../types'

import { ScanSearchIcon } from 'lucide-react'

import { assignField, REGION_FIELD } from './_shared'

const MODEL_VAR_FIELD: TextField = {
  default: 'self.model',
  description: '传入“选择 YOLO 文件”初始化后的变量',
  key: 'model',
  label: 'YOLO 模型变量',
  required: true,
  type: 'text'
}

const YOLO_TARGET_FIELD: TextField = {
  description: '模型中的类别名称',
  key: 'target',
  label: '查找目标',
  placeholder: '例如：person',
  required: true,
  type: 'text'
}

/**
 * YOLO 识别
 */
export const YOLO_CATEGORY: FunctionCategory = {
  icon: ScanSearchIcon,
  id: 'yolo',
  name: 'YOLO 识别',
  functions: [
    {
      buildCode: '{assign} = self.load_model("{path}")',
      description: '选择 ONNX 模型文件并初始化，之后传给 YOLO 识别函数',
      id: 'vision.load-model',
      keywords: ['load_model', 'onnx', 'yolo', '模型', '初始化'],
      name: '加载模型',
      fields: [
        { accept: ['onnx'], key: 'path', label: 'YOLO 模型文件', required: true, type: 'file' },
        {
          default: 'self.model',
          description: '之后把该变量传给 YOLO 识别函数',
          key: 'assign',
          label: '保存到变量',
          required: true,
          type: 'text'
        }
      ]
    },
    {
      buildCode: '{assign} = self.find_yolo({model}, target="{target}", threshold={threshold}, region={region})',
      description: '查找指定类别的所有目标，按置信度降序返回',
      id: 'vision.find-yolo',
      keywords: ['find_yolo', 'yolo', 'onnx', 'model', '找图', '识图'],
      name: 'YOLO 查找目标',
      fields: [
        MODEL_VAR_FIELD,
        YOLO_TARGET_FIELD,
        { default: 0.25, key: 'threshold', label: '置信度', max: 1, min: 0, step: 0.01, type: 'number' },
        REGION_FIELD,
        { default: 'boxes', description: 'Box 列表，按置信度降序', key: 'assign', label: '保存到变量', required: true, type: 'text' }
      ]
    },
    {
      buildCode: '{assign}self.wait_yolo({model}, target="{target}", threshold={threshold}, region={region}, time_out={timeOut})',
      description: '轮询画面直到指定类别的目标出现',
      id: 'vision.wait-yolo',
      keywords: ['wait_yolo', 'yolo', '等待', '找图'],
      name: 'YOLO 等待目标出现',
      fields: [
        MODEL_VAR_FIELD,
        YOLO_TARGET_FIELD,
        { default: 0.25, key: 'threshold', label: '置信度', max: 1, min: 0, step: 0.01, type: 'number' },
        REGION_FIELD,
        { default: 10, description: '0 表示无限等待', key: 'timeOut', label: '超时时间', min: 0, step: 1, type: 'number', unit: '秒' },
        assignField('yolo_box')
      ]
    },
    {
      description: '等待指定类别的目标出现并点击它',
      id: 'vision.wait-click-yolo',
      keywords: ['wait_click_yolo', 'yolo', '等待', '点击'],
      name: 'YOLO 等待目标并点击',
      buildCode:
        'self.wait_click_yolo({model}, target="{target}", threshold={threshold}, region={region}, time_out={timeOut}, after_sleep={afterSleep})',
      fields: [
        MODEL_VAR_FIELD,
        YOLO_TARGET_FIELD,
        { default: 0.25, key: 'threshold', label: '置信度', max: 1, min: 0, step: 0.01, type: 'number' },
        REGION_FIELD,
        { default: 10, description: '0 表示无限等待', key: 'timeOut', label: '超时时间', min: 0, step: 1, type: 'number', unit: '秒' },
        { default: 0.1, key: 'afterSleep', label: '点击后等待', min: 0, step: 0.1, type: 'number', unit: '秒' }
      ]
    }
  ]
}
