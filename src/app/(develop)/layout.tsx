import React from 'react'

export default function Layout({ children }: React.PropsWithChildren) {
  return <React.Suspense fallback={null}>{children}</React.Suspense>
}
