import type { ScriptField } from '../../_utils/types'
import type React from 'react'
import type { UseControllerReturn } from 'react-hook-form'

import { Boolean } from './boolean'
import { Color } from './color'
import { Default } from './default'
import { File } from './file'
import { Image } from './image'
import { Key } from './key'
import { Number } from './number'
import { Point } from './point'
import { Region } from './region'
import { Select } from './select'
import { Text } from './text'

export type FieldMapping = {
  [K in ScriptField['type']]: React.ComponentType<{
    controllerProps: UseControllerReturn
    field: Extract<ScriptField, { type: K }>
  }>
}

interface FieldsProps {
  controllerProps: UseControllerReturn
  field: ScriptField
}

export function Fields({ controllerProps, field }: FieldsProps) {
  const FieldComponent = fieldMapping[field.type] ?? Default

  // @ts-ignore
  return <FieldComponent controllerProps={controllerProps} field={field} />
}

const fieldMapping: FieldMapping = {
  boolean: Boolean,
  color: Color,
  file: File,
  image: Image,
  key: Key,
  number: Number,
  point: Point,
  regin: Region,
  select: Select,
  text: Text
}
