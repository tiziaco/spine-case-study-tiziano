import { useMemo, useState } from "react"

import { TopBar } from "@/components/screen/top-bar"

import { AlarmQueue } from "@/components/alarms/alarm-queue"
import { ConnectionBanner, useConnectionProblem } from "@/components/connection/connection-banner"
import { ConnectionPill, connectionState } from "@/components/connection/connection-pill"
import type { MapFocusRequest } from "@/components/map/map-focus"
import { SiteMap } from "@/components/map/site-map"
import { SensorStatus } from "@/components/sensors/sensor-status"
import { ModeChip } from "@/components/timeline/mode-chip"
import { ReviewBar } from "@/components/timeline/review-bar"
import { TimelineBar } from "@/components/timeline/timeline-bar"
import { Skeleton } from "@/components/ui/skeleton"
import {
  type Alarm,
  type AlarmSpan,
  alarmedObjects,
  alarmSpans,
  queueGroups,
  replayStart,
  useAlarmLabels,
  useAlarms,
} from "@/lib/api/alarms"
import { useEventStream } from "@/lib/api/events"
import {
  objectOf,
  type PictureObject,
  type SensorHealth,
  sensorRows,
  timelineRange,
  usePicture,
  useSnapshot,
} from "@/lib/api/picture"
import { useSite } from "@/lib/api/site"
import { type Highlight, type HighlightReport, highlightedAlarmId, nextHighlight, type Review } from "@/lib/highlight"
import { messages } from "@/lib/messages"

// One constant each, so an empty picture or list is not a new array every render.
const NO_OBJECTS: PictureObject[] = []
const NO_ALARMS: Alarm[] = []
const NO_IDS: string[] = []
const NO_SENSORS: SensorHealth[] = []
const NO_SPANS: AlarmSpan[] = []

// The one screen: top bar (mode, connection and sensors pills), map | alarm panel, timeline bar, connection banner.
// It owns the alarm list, because the map needs the same data, and the highlight, shared by the list, the sensors
// popover and the map.
// Live: the map draws the live picture. Review (the timeline set T): the map draws the saved picture at T, its
// markers show the sensor states at T, and the sensors pill, the alarm list, the banner and the live picture in the
// cache keep going live.
export function OperatorScreen() {
  // Connection flow (architecture.md): site, then the event stream, then the snapshot once connected.
  const site = useSite()
  const stream = useEventStream({ enabled: site.isSuccess })
  const siteFailed = site.failureCount > 0 // reset by a successful read
  // Pending while it retries. A 4xx is not retried: the read has failed for good, and the map area says so.
  const siteRetrying = site.isPending && siteFailed
  const problem = useConnectionProblem(stream.status, stream.freshAt, siteRetrying)
  const connection = connectionState(stream.status, siteFailed, problem !== null)
  const [review, setReview] = useState<Review | null>(null) // null = live; alarmId set when it came from a Replay
  const reviewAtMs = review?.atMs ?? null
  const live = usePicture({ enabled: stream.status !== "connecting" })
  const snapshot = useSnapshot(reviewAtMs)
  const shown = reviewAtMs === null ? live.data : snapshot.data // in review, never the live picture
  const sensors = sensorRows(live.data) // always the live picture, in both modes
  const alarms = useAlarms({ enabled: stream.status !== "connecting" })
  // In review the marking is as of the picture on screen: its own time, which is T except inside a feed gap.
  const alarmed = useMemo(
    () => alarmedObjects(alarms.data ?? NO_ALARMS, reviewAtMs === null ? null : (shown?.at_ms ?? reviewAtMs)),
    [alarms.data, reviewAtMs, shown?.at_ms],
  )
  const [highlight, setHighlight] = useState<Highlight>(null)
  // Rows, the card, pins and popover rows report themselves; a release clears only its own highlight.
  const reportHighlight =
    (kind: "alarm" | "sensor"): HighlightReport =>
    (id, active) =>
      setHighlight((prev) => nextHighlight(prev, { kind, id }, active))
  // The sidebar rings the hovered alarm, else the replayed one. The map follows only a click: the replayed alarm, and
  // its object in the picture on screen. In live, and in review by dragging, it follows none.
  const ringedId = highlightedAlarmId(highlight, review)
  const focusedId = review?.alarmId ?? null
  const focusedObject = objectOf(alarms.data?.find((a) => a.id === focusedId), shown)
  // Numbered the first time they are seen, for this browser session. The queue is always on the live clock.
  const labels = useAlarmLabels(alarms.data)
  const groups = alarms.data && queueGroups(alarms.data, live.data?.at_ms ?? null)
  const range = timelineRange(live.data)
  const [focus, setFocus] = useState<MapFocusRequest | null>(null)
  // Show on map: to the object in the picture on screen, or to where the alarm last saw it when the object is not
  // there (lost, or not there yet at T).
  const showOnMap = (alarm: Alarm) => {
    const object = shown?.objects.find((o) => o.id === alarm.object_id)
    setFocus((prev) => ({ lat: object?.lat ?? alarm.lat, lon: object?.lon ?? alarm.lon, seq: (prev?.seq ?? 0) + 1 }))
  }
  // Replay: review from 3 s before the alarm opened, the alarm selected; also from review, to another or the same one.
  const replay = (alarm: Alarm) => {
    const atMs = replayStart(alarm, range)
    if (atMs !== null) setReview({ atMs, alarmId: alarm.id })
  }
  // A click on a pin selects its alarm: in review at the same T (the pin is on the map at T), from live by replaying
  // it. From live it cannot when its Replay cannot (opened before the timeline's left end).
  const canSelect = (alarm: Alarm) => review !== null || replayStart(alarm, range) !== null
  const select = (alarm: Alarm) => {
    if (review === null) replay(alarm)
    else setReview({ atMs: review.atMs, alarmId: alarm.id })
  }
  const timeZone = site.data?.timezone ?? null

  return (
    <div className="grid h-full grid-rows-[auto_1fr_auto]">
      <TopBar
        clock={<ModeChip liveAtMs={live.data?.at_ms ?? null} reviewAtMs={reviewAtMs} timeZone={timeZone} />}
        connection={<ConnectionPill state={connection} beatAt={stream.freshAt} />}
        sensors={
          // Out of date while the connection banner shows: the pill and the banner never disagree.
          <SensorStatus
            rows={sensors}
            atMs={live.data?.at_ms ?? null}
            timeZone={timeZone}
            stale={problem !== null}
            onHighlight={reportHighlight("sensor")}
          />
        }
      />
      <main className="grid min-h-0 grid-cols-[26rem_1fr]">
        <aside className="min-h-0 overflow-y-auto border-r border-line bg-surface p-4">
          <AlarmQueue
            groups={groups}
            site={site.data}
            atMs={live.data?.at_ms ?? null}
            labels={labels}
            highlightedAlarmId={ringedId}
            onHighlight={reportHighlight("alarm")}
            onShowOnMap={showOnMap}
            range={range}
            replayingAlarmId={review?.alarmId ?? null}
            onReplay={replay}
            // From the live picture: in review there is no "now", so the chips are plain.
            nextDetecting={review === null ? (objectOf(groups?.next, live.data)?.fresh_sensors ?? NO_IDS) : null}
          />
        </aside>
        {/* Leaflet needs a sized container: the map fills this cell absolutely. */}
        <section className="relative isolate min-h-0">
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
                labels={labels}
                nextAlarmId={groups?.next?.id ?? null}
                atMs={shown?.at_ms ?? null}
                sensorStates={shown?.sensors ?? NO_SENSORS}
                focusedAlarmId={focusedId}
                focusedObject={focusedObject}
                highlightedSensorId={highlight?.kind === "sensor" ? highlight.id : null}
                onHighlight={reportHighlight("alarm")}
                canSelect={canSelect}
                onSelect={select}
                focus={focus}
              />
            )}
          </div>
          {/* Out of date while the banner shows: an amber hatch over the map, under the frame and the banner. */}
          {problem !== null && (
            <div data-testid="stale-hatch" className="stale-hatch pointer-events-none absolute inset-0 z-[1050]" />
          )}
          {/* Review: a blue frame over the map, above Leaflet's panes, letting the map take the pointer. */}
          {reviewAtMs !== null && (
            <div data-testid="review-frame" className="pointer-events-none absolute inset-0 z-[1100] border-4 border-review" />
          )}
          {/* Above Leaflet's panes and controls (z-index up to 1000). */}
          <div className="pointer-events-none absolute inset-x-4 top-4 z-[1100] flex justify-center">
            <div className="pointer-events-auto flex w-full max-w-xl flex-col gap-2">
              {reviewAtMs !== null && site.isSuccess && (
                <ReviewBar
                  reviewAtMs={reviewAtMs}
                  replayingLabel={review?.alarmId ? (labels.get(review.alarmId) ?? null) : null}
                  picture={snapshot.data}
                  loading={snapshot.isPlaceholderData}
                  failed={snapshot.isError}
                  liveAtMs={live.data?.at_ms ?? null}
                  timeZone={site.data.timezone}
                  onBackToLive={() => setReview(null)}
                />
              )}
              <ConnectionBanner problem={problem} />
            </div>
          </div>
        </section>
      </main>
      {/* The same height before the site has loaded, so the map does not jump. */}
      <footer className="min-h-16 border-t px-4 pt-4">
        {site.isSuccess && (
          <TimelineBar
            range={range}
            spans={range === null ? NO_SPANS : alarmSpans(alarms.data ?? NO_ALARMS, range, labels)}
            reviewAtMs={reviewAtMs}
            timeZone={site.data.timezone}
            onReview={(atMs) => setReview((prev) => (atMs === null ? null : { atMs, alarmId: prev?.alarmId ?? null }))}
          />
        )}
      </footer>
    </div>
  )
}
