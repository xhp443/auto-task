'use client'

import React from 'react'

import { pick } from 'es-toolkit'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useShallow } from 'zustand/shallow'

import { useLocalStore } from '@/store/local'

/**
 * 记录上次访问的路由；进入时回到该页面
 */
export function RouteMemory() {
  return (
    <React.Suspense fallback={null}>
      <RouteMemoryInner />
    </React.Suspense>
  )
}

function RouteMemoryInner() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const { setLastRoute } = useLocalStore(useShallow(state => pick(state, ['setLastRoute'])))

  React.useLayoutEffect(() => {
    // 静态导出的水合渲染拿到的是初始状态，这里直接读已水合的持久化状态
    router.replace(useLocalStore.getState().lastRoute)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  React.useEffect(() => {
    setLastRoute(`${pathname}?${searchParams.toString()}`)
  }, [pathname, searchParams, setLastRoute])

  return null
}
