import { Skeleton } from "@/components/ui/skeleton"

// Its own file so it ships in the page's first bundle, ahead of the screen it stands in for.
export function OperatorScreenSkeleton() {
  return (
    <div className="grid h-full grid-rows-[auto_1fr_auto] gap-2 p-2">
      <Skeleton className="h-10" />
      <div className="grid grid-cols-[1fr_24rem] gap-2">
        <Skeleton />
        <Skeleton />
      </div>
      <Skeleton className="h-16" />
    </div>
  )
}
