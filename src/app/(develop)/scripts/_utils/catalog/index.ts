import type { FunctionCategory } from '../types'

import { CAPTURE_CATEGORY } from './capture'
import { COLOR_CATEGORY } from './color'
import { FLOW_CATEGORY } from './flow'
import { IMAGE_CATEGORY } from './image'
import { KEYBOARD_CATEGORY } from './keyboard'
import { MOUSE_CATEGORY } from './mouse'
import { OCR_CATEGORY } from './ocr'
import { OVERLAY_CATEGORY } from './overlay'
import { WINDOW_CATEGORY } from './window'
import { YOLO_CATEGORY } from './yolo'

/**
 * 内置功能目录
 */
export const FUNCTION_CATEGORIES: readonly FunctionCategory[] = [
  MOUSE_CATEGORY,
  KEYBOARD_CATEGORY,
  COLOR_CATEGORY,
  OCR_CATEGORY,
  IMAGE_CATEGORY,
  YOLO_CATEGORY,
  CAPTURE_CATEGORY,
  OVERLAY_CATEGORY,
  WINDOW_CATEGORY,
  FLOW_CATEGORY
]

/**
 * 脚本函数扁平列表
 */
export const SCRIPT_FUNCTIONS = FUNCTION_CATEGORIES.flatMap(category => category.functions)

/**
 * 脚本函数 ID 到函数的映射
 */
export const SCRIPT_FUNCTION_MAP = new Map(SCRIPT_FUNCTIONS.map(fn => [fn.id, fn]))
