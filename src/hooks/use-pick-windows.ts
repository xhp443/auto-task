import React from 'react'
import useSWR from 'swr'

import { listPickWindows } from '@/utils/invoke'
import { isTauriRuntime } from '@/utils/tauri'

const EMPTY_WINDOWS: Invoke.PickWindow[] = []

/**
 * 当前可截图的顶层窗口列表，多处共用同一份 SWR 缓存
 *
 * `enabled` 为 false 时暂停请求，重新启用时会重新拉取。
 */
export function usePickWindows(enabled = true) {
  const { data, error, isLoading, isValidating, mutate } = useSWR<Invoke.PickWindow[], Error>(
    enabled && isTauriRuntime() ? '01a2d594-5881-74ef-a415-dbd9ffad7e68' : null,
    listPickWindows,
    {
      shouldRetryOnError: false
    }
  )

  const refresh = React.useCallback(() => mutate(), [mutate])

  return {
    error,
    /** 是否已经拿到过窗口列表 */
    loaded: data !== undefined,
    loading: isLoading || isValidating,
    /** 重新拉取窗口列表 */
    refresh,
    /** 窗口列表，尚未加载时为空数组 */
    windows: data ?? EMPTY_WINDOWS
  }
}
