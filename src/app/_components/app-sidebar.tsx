'use client'

import Link from 'next/link'
import React from 'react'

import { cn } from 'cn'
import { isNull } from 'es-toolkit'
import {
  BotIcon,
  CameraIcon,
  CircleChevronLeftIcon,
  CodeIcon,
  DraftingCompassIcon,
  FileCode2Icon,
  MousePointerClickIcon,
  PanelLeftClose,
  PanelLeftOpen,
  SettingsIcon
} from 'lucide-react'
import { usePathname, useRouter } from 'next/navigation'

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  useSidebar
} from '@/components/ui/sidebar'

/**
 * 侧边栏导航配置
 */
const NAV_GROUPS = [
  {
    items: [{ icon: <BotIcon />, title: '任务', url: '/tasks' }],
    title: '运行'
  },
  {
    title: '开发',
    items: [
      { icon: <CodeIcon />, title: '脚本', url: '/scripts' },
      { icon: <FileCode2Icon />, title: '模板', url: '/templates' }
    ]
  },
  {
    title: '工具',
    items: [
      { icon: <DraftingCompassIcon />, title: '绘制', url: '/draw' },
      { icon: <CameraIcon />, title: '截图', url: '/screenshot' },
      { icon: <MousePointerClickIcon />, title: '录制', url: '/recorder' }
    ]
  }
]

export function AppSidebar() {
  const pathname = usePathname()
  const router = useRouter()

  const { open, toggleSidebar } = useSidebar()

  return (
    <Sidebar collapsible="icon">
      <SidebarContent>
        {NAV_GROUPS.map(group => (
          <SidebarGroup key={group.title} className="overflow-clip">
            <SidebarGroupLabel>{group.title}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-1">
                {group.items.map(item => (
                  <SidebarMenuItem key={item.title} className="has-focus-visible:z-10">
                    <SidebarMenuButton isActive={pathname === item.url} render={<Link href={item.url} prefetch={false} />} tooltip={item.title}>
                      {item.icon}
                      <SidebarMenuButtonText open={open}>{item.title}</SidebarMenuButtonText>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu className="gap-1">
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="返回"
              onClick={() => {
                router.back()
              }}
            >
              <CircleChevronLeftIcon />
              <SidebarMenuButtonText open={open}>返回</SidebarMenuButtonText>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton isActive={pathname === '/settings'} render={<Link href="/settings" prefetch={false} />} tooltip="设置">
              <SettingsIcon />
              <SidebarMenuButtonText open={open}>设置</SidebarMenuButtonText>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip={open ? '收起' : '展开'} onClick={toggleSidebar}>
              {open ? <PanelLeftClose /> : <PanelLeftOpen />}
              <SidebarMenuButtonText open={open}>{open ? '收起' : '展开'}</SidebarMenuButtonText>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}

export function AppSidebarProvider({ children }: React.PropsWithChildren) {
  const [open, setOpen] = React.useState<boolean | null>(null)

  React.useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(document.cookie.includes('sidebar_state') ? document.cookie.includes('sidebar_state=true') : true)
  }, [])

  if (isNull(open)) return null

  return (
    <SidebarProvider
      open={open}
      style={
        {
          '--sidebar-width': '10rem'
        } as React.CSSProperties
      }
      onOpenChange={setOpen}
    >
      {children}
    </SidebarProvider>
  )
}

function SidebarMenuButtonText({
  className,
  open,
  ...props
}: React.ComponentProps<'span'> & {
  open: boolean
}) {
  return (
    <span
      className={cn(
        'text-clip!',
        'opacity-100 transition-all transition-discrete duration-300 starting:opacity-0',
        {
          'hidden opacity-0': !open
        },
        className
      )}
      {...props}
    />
  )
}
