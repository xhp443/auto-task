import type { FunctionCategory } from '../types'

import { BlendIcon } from 'lucide-react'

/**
 * 遮罩
 */
export const OVERLAY_CATEGORY: FunctionCategory = {
  icon: BlendIcon,
  id: 'overlay',
  name: '遮罩',
  functions: [
    {
      buildCode: 'self.show_blur_mask(region={region}{radius}, duration={duration}, mode="{mode}")',
      description: '显示置顶实时模糊遮罩，鼠标可以穿透',
      id: 'overlay.blur-mask',
      keywords: ['blur', 'mask', 'overlay', '模糊', '遮罩'],
      name: '模糊遮罩',
      fields: [
        {
          default: 'window',
          key: 'mode',
          label: '遮罩模式',
          type: 'select',
          options: [
            { label: '指定窗口', value: 'window' },
            { label: '屏幕区域', value: 'screen' }
          ]
        },
        {
          default: [0, 0, 1, 1],
          description: '窗口模式：相对目标窗口客户区；屏幕模式：相对整个屏幕',
          key: 'region',
          label: '显示区域（比例 0~1）',
          required: true,
          type: 'regin'
        },
        {
          default: 10,
          description: '对应 CSS blur() 的模糊半径',
          key: 'radius',
          label: '模糊半径',
          max: 100,
          min: 0,
          step: 1,
          type: 'number',
          unit: 'px',
          codeTemplate(value, values) {
            if (values.mode === 'window') {
              return ', radius=' + String(value)
            }
            return ''
          }
        },
        {
          default: 0,
          description: '0 表示一直显示，直到调用 hide_blur_mask() 或停止任务',
          key: 'duration',
          label: '持续时间',
          min: 0,
          step: 0.5,
          type: 'number',
          unit: '秒'
        }
      ],
      onValuesChange(container, values) {
        container.querySelector<HTMLDivElement>('[data-slot="field"]:has(input[id="radius"])')?.toggleAttribute('hidden', values.mode === 'screen')
      }
    }
  ]
}
