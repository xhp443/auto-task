'use client'

import useSWR from 'swr'

import { toast } from 'sonner'

import { FieldGroup, FieldLegend, FieldSeparator, FieldSet } from '@/components/ui/field'
import { DEFAULT_SETTINGS, fetchSettings, saveSettings, type Settings } from '@/utils/settings'

import { Method } from './_components/method'
import { ShortcutInput } from './_components/shortcut-input'
import { Theme } from './_components/theme'

export default function Page() {
  const { data, isLoading, mutate } = useSWR('01a2600a-0548-70bc-899c-4036d111ed6f', fetchSettings, {
    fallbackData: DEFAULT_SETTINGS
  })

  const settings = data ?? DEFAULT_SETTINGS

  const update = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch }

    void mutate(saveSettings(next), { optimisticData: next, revalidate: false, rollbackOnError: true }).catch(error => {
      toast.error(String(error))
    })
  }

  return (
    <FieldSet className="-ml-1 h-full max-w-4xl scrollbar-thin gap-6 overflow-y-auto pr-4 pl-1">
      <FieldLegend className="mb-8 text-2xl!">设置</FieldLegend>
      <FieldGroup>
        <Theme />
      </FieldGroup>
      <FieldSeparator />
      <FieldGroup className="grid grid-cols-2 gap-4">
        <Method disabled={isLoading} settings={settings} onChange={update} />
      </FieldGroup>
      <FieldSeparator />
      <FieldGroup>
        <ShortcutInput
          disabled={isLoading}
          value={settings.pickShortcut}
          onChange={pickShortcut => {
            update({ pickShortcut })
          }}
        />
      </FieldGroup>
    </FieldSet>
  )
}
