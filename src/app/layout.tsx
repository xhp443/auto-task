import '@/globals.css'

import type { Metadata } from 'next'

import { cn } from 'cn'
import { Cascadia_Code, Inter } from 'next/font/google'
import { SWRConfig } from 'swr'

import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { TaskRunsProvider } from '@/provider/task-runs-provider'
import { ThemeProvider } from '@/provider/theme-provider'

import { AppSidebar, AppSidebarProvider } from './_components/app-sidebar'
import { DisableContextMenu } from './_components/disable-context-menu'
import { PreloadEditor } from './_components/preload-editor'
import { RouteMemory } from './_components/route-memory'

const inter = Inter({ subsets: ['latin'], variable: '--font-sans' })
const code = Cascadia_Code({ adjustFontFallback: false, display: 'swap', subsets: ['latin'], variable: '--font-code' })

export const metadata: Metadata = {
  description: '自动化脚本运行时',
  title: 'Auto Task'
}

export default function Layout({ children }: LayoutProps<'/'>) {
  return (
    <html suppressHydrationWarning className={cn('h-full antialiased', inter.variable, code.variable)} lang="zh-CN">
      <body className="flex h-full">
        <DisableContextMenu />
        <PreloadEditor />
        <RouteMemory />

        <ThemeProvider>
          <Toaster position="top-center" />

          <SWRConfig
            value={{
              revalidateOnFocus: false,
              revalidateOnReconnect: false
            }}
          >
            <TooltipProvider delay={600}>
              <TaskRunsProvider>
                <AppSidebarProvider>
                  <AppSidebar />
                  <main className="w-full p-6">{children}</main>
                </AppSidebarProvider>
              </TaskRunsProvider>
            </TooltipProvider>
          </SWRConfig>
        </ThemeProvider>
      </body>
    </html>
  )
}
