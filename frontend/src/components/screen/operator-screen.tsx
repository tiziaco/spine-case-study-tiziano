import { useMemo, useState } from "react"

import { AlarmList } from "@/components/alarms/alarm-list"
import { ConnectionBanner, useConnectionProblem } from "@/components/connection/connection-banner"
import { ConnectionPill, connectionState } from "@/components/connection/connection-pill"
import { SiteMap } from "@/components/map/site-map"
import { SensorFaults } from "@/components/sensors/sensor-faults"
import { ReviewBar } from "@/components/timeline/review-bar"
import { TimelineBar } from "@/components/timeline/timeline-bar"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { type Alarm, alarmedObjects, useAlarms } from "@/lib/api/alarms"
import { useEventStream } from "@/lib/api/events"
import {
  type PictureObject,
  type SensorHealth,
  sensorFaults,
  timelineRange,
  usePicture,
  useSnapshot,
} from "@/lib/api/picture"
import { useSite } from "@/lib/api/site"
import { messages } from "@/lib/messages"
import { getOperator, OPERATOR_MAX_LENGTH, saveOperator, toOperator } from "@/lib/operator"

// One constant each, so an empty picture or list is not a new array every render.
const NO_OBJECTS: PictureObject[] = []
const NO_ALARMS: Alarm[] = []
const NO_SENSORS: SensorHealth[] = []

// The one screen: map | sensor block and alarm panel, timeline bar, connection banner. It owns the alarm list,
// because the map needs the same data, and the operator's name.
// Live: the map draws the live picture. Review (the timeline set T): the map draws the saved picture at T, its
// markers show the sensor states at T, and the sensor block, the alarm list, the banner and the live picture in the
// cache keep going live.
export function OperatorScreen() {
  // Connection flow (architecture.md): site, then the event stream, then the snapshot once connected.
  const site = useSite()
  const stream = useEventStream({ enabled: site.isSuccess })
  const siteFailed = site.failureCount > 0 // reset by a successful read
  // Pending while it retries. A 4xx is not retried: the read has failed for good, and the map area says so.
  const siteRetrying = site.isPending && siteFailed
  const problem = useConnectionProblem(stream.status, stream.freshAt, siteRetrying)
  const connection = connectionState(stream.status, siteFailed)
  const [reviewAtMs, setReviewAtMs] = useState<number | null>(null) // null = live
  const live = usePicture({ enabled: stream.status !== "connecting" })
  const snapshot = useSnapshot(reviewAtMs)
  const shown = reviewAtMs === null ? live.data : snapshot.data // in review, never the live picture
  const faults = sensorFaults(live.data) // always the live picture, in both modes
  const alarms = useAlarms({ enabled: stream.status !== "connecting" })
  // In review the marking is as of the picture on screen: its own time, which is T except inside a feed gap.
  const alarmed = useMemo(
    () => alarmedObjects(alarms.data ?? NO_ALARMS, reviewAtMs === null ? null : (shown?.at_ms ?? reviewAtMs)),
    [alarms.data, reviewAtMs, shown?.at_ms],
  )
  const [name, setName] = useState(() => getOperator() ?? "") // safe: the screen only runs in the browser
  const operator = toOperator(name)

  return (
    <div className="grid h-full grid-rows-[auto_1fr_auto]">
      <header className="flex items-center justify-between border-b px-4 py-2">
        <h1 className="font-heading text-lg font-semibold">Site picture</h1>
        <div className="flex items-center gap-2 text-sm">
          <label htmlFor="operator">{messages.operator.label}</label>
          <Input
            id="operator"
            className="w-48"
            placeholder={messages.operator.placeholder}
            maxLength={OPERATOR_MAX_LENGTH}
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              saveOperator(e.target.value)
            }}
          />
          <span className="text-muted-foreground">
            {operator ? messages.operator.recording(operator) : messages.operator.missing}
          </span>
        </div>
        <ConnectionPill state={connection} beatAt={stream.freshAt} />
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
              <SiteMap
                site={site.data}
                objects={shown?.objects ?? NO_OBJECTS}
                alarmed={alarmed}
                sensorStates={shown?.sensors ?? NO_SENSORS}
              />
            )}
          </div>
          {/* Review: an amber frame over the map, above Leaflet's panes, letting the map take the pointer. */}
          {reviewAtMs !== null && (
            <div className="pointer-events-none absolute inset-0 z-[1100] border-4 border-amber-500" />
          )}
          {/* Above Leaflet's panes and controls (z-index up to 1000). */}
          <div className="pointer-events-none absolute inset-x-4 top-4 z-[1100] flex justify-center">
            <div className="pointer-events-auto flex w-full max-w-xl flex-col gap-2">
              {reviewAtMs !== null && site.isSuccess && (
                <ReviewBar
                  reviewAtMs={reviewAtMs}
                  picture={snapshot.data}
                  loading={snapshot.isPlaceholderData}
                  failed={snapshot.isError}
                  liveAtMs={live.data?.at_ms ?? null}
                  timeZone={site.data.timezone}
                  onBackToLive={() => setReviewAtMs(null)}
                />
              )}
              <ConnectionBanner problem={problem} />
            </div>
          </div>
        </section>
        <aside className="flex min-h-0 flex-col border-l">
          {/* Pinned above the alarms. Hidden while the connection banner shows: then the states are out of date. */}
          {problem === null && site.isSuccess && faults.length > 0 && (
            <div className="shrink-0 border-b p-4">
              <SensorFaults
                faults={faults}
                atMs={live.data?.at_ms ?? null}
                timeZone={site.data.timezone}
                review={reviewAtMs !== null}
              />
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <h2 className="mb-2 font-heading font-semibold">
              {reviewAtMs === null ? messages.alarms.title : messages.alarms.titleLive}
            </h2>
            <AlarmList alarms={alarms.data} site={site.data} atMs={live.data?.at_ms ?? null} operator={operator} />
          </div>
        </aside>
      </main>
      {/* The same height before the site has loaded, so the map does not jump. */}
      <footer className="min-h-16 border-t px-4 pt-4">
        {site.isSuccess && (
          <TimelineBar
            range={timelineRange(live.data)}
            reviewAtMs={reviewAtMs}
            timeZone={site.data.timezone}
            onReview={setReviewAtMs}
          />
        )}
      </footer>
    </div>
  )
}
