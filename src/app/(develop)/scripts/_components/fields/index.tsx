import type { ScriptField } from './types'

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
import { Separator } from './separator'
import { Text } from './text'
import { Window } from './window'

interface FieldsProps {
  field: ScriptField
}

export function Fields({ field }: FieldsProps) {
  switch (field.type) {
    case 'boolean':
      return <Boolean field={field} />
    case 'color':
      return <Color field={field} />
    case 'file':
      return <File field={field} />
    case 'image':
      // eslint-disable-next-line jsx-a11y/alt-text
      return <Image field={field} />
    case 'key':
      return <Key field={field} />
    case 'number':
      return <Number field={field} />
    case 'point':
      return <Point field={field} />
    case 'regin':
      return <Region field={field} />
    case 'select':
      return <Select field={field} />
    case 'separator':
      return <Separator field={field} />
    case 'text':
      return <Text field={field} />
    case 'window':
      return <Window field={field} />
    default:
      return <Default field={field} />
  }
}
