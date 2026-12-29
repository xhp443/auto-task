import { Skeleton } from '@/components/ui/skeleton'

export default function Loading() {
  return (
    <div className="grid h-full grid-cols-[20rem_1fr] gap-4">
      <Skeleton className="rounded-xl bg-card ring ring-foreground/10" />
      <Skeleton className="rounded-xl bg-card ring ring-foreground/10" />
    </div>
  )
}
