import type { ReginField } from '../../_components/fields/types'

export const REGION_FIELD: ReginField = {
  default: [0, 0, 1, 1],
  description: '默认 (0, 0, 1, 1)，即整个目标窗口',
  key: 'region',
  label: '识别区域（比例 0~1）',
  type: 'regin'
}
