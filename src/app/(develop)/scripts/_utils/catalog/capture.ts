import type { FunctionCategory } from '../types'

import { CameraIcon } from 'lucide-react'

/**
 * 截图
 */
export const CAPTURE_CATEGORY: FunctionCategory = {
  icon: CameraIcon,
  id: 'capture',
  name: '截图',
  functions: [
    {
      buildCode: 'self.screenshot("{directory}", "{name}")',
      description: '按设置里的截图方式抓一张画面保存为图片，并返回 Frame 供识别使用',
      id: 'capture.screenshot',
      keywords: ['screenshot', 'capture', 'save', '截图', '抓图', '保存'],
      name: '截图保存',
      fields: [
        {
          description: '点击按钮选择文件夹，不存在会自动创建',
          directory: true,
          key: 'directory',
          label: '保存目录',
          required: true,
          type: 'file'
        },
        { default: 'debug', description: '没有扩展名时补 .png', key: 'name', label: '截图名称', required: true, type: 'text' }
      ]
    }
  ]
}
