import { Button } from '@/components/ui/button'

interface ImageZoomBadgeProps {
  scale: number
  onReset: () => void
}

export function ImageZoomBadge({ scale, onReset }: ImageZoomBadgeProps) {
  if (scale <= 1) return null

  return (
    <div className="absolute right-3 bottom-3 z-10 flex items-center gap-1 rounded-md border bg-background/90 px-2 py-1 text-xs shadow-sm">
      <span className="font-mono">{Math.round(scale * 100)}%</span>
      <Button className="h-6 px-2 text-xs" size="sm" variant="ghost" onClick={onReset}>
        重置
      </Button>
    </div>
  )
}
