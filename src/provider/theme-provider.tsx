'use client'

import type React from 'react'

import { ThemeProvider as NextThemesProvider } from 'next-themes'

export function ThemeProvider({ children }: React.PropsWithChildren) {
  return (
    <NextThemesProvider disableTransitionOnChange enableSystem attribute="class" defaultTheme="system">
      {children}
    </NextThemesProvider>
  )
}
