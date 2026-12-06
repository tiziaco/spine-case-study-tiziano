import { ConnectionBanner } from "@/components/connection/connection-banner"
import { SiteMap } from "@/components/map/site-map"
import { Skeleton } from "@/components/ui/skeleton"
import { useEventStream } from "@/lib/api/events"
import { useHealth } from "@/lib/api/health"
import { type PictureObject, usePicture } from "@/lib/api/picture"
import { useSite } from "@/lib/api/site"
import { messages } from "@/lib/messages"

const NO_OBJECTS: PictureObject[] = [] // one constant, so an empty picture is not a new array every render

// The one screen: map | alarm panel, timeline bar, connection banner. Alarms and timeline are placeholders for now.
export function OperatorScreen() {
  const health = useHealth()
  // Connection flow (architecture.md): site, then the event stream, then the snapshot once connected.
  const site = useSite()
  const stream = useEventStream({ enabled: site.isSuccess })
  const picture = usePicture({ enabled: stream.status !== "connecting" })
  const status = health.isPending
    ? messages.status.checking
    : health.isSuccess
      ? messages.status.ok
      : messages.status.down

  return (
    <div className="grid h-full grid-rows-[auto_1fr_auto]">
      <header className="flex items-center justify-between border-b px-4 py-2">
        <h1 className="font-heading text-lg font-semibold">Site picture</h1>
        <span className="text-sm text-muted-foreground">{status}</span>
      </header>
      <main className="grid min-h-0 grid-cols-[1fr_24rem]">
        {/* Leaflet needs a sized container: the map fills this cell absolutely. */}
        <section className="relative min-h-0">
          <div className="absolute inset-0">
            {site.isPending ? (
              <Skeleton className="h-full rounded-none" />
            ) : site.isError ? (
              // The central handler has already toasted; this keeps the empty area from looking like a map.
              <p className="grid h-full place-items-center bg-muted text-muted-foreground">
                {messages.map.unavailable}
              </p>
            ) : (
              <SiteMap site={site.data} objects={picture.data?.objects ?? NO_OBJECTS} />
            )}
          </div>
          {/* Above Leaflet's panes and controls (z-index up to 1000). */}
          <div className="pointer-events-none absolute inset-x-4 top-4 z-[1100] flex justify-center">
            <div className="pointer-events-auto w-full max-w-xl">
              <ConnectionBanner status={stream.status} freshAt={stream.freshAt} />
            </div>
          </div>
        </section>
        <aside className="border-l p-4 text-muted-foreground">{messages.placeholders.alarms}</aside>
      </main>
      <footer className="border-t px-4 py-4 text-muted-foreground">{messages.placeholders.timeline}</footer>
    </div>
  )
}
