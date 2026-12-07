import { Button } from "@/components/ui/button"
import type { Picture } from "@/lib/api/picture"
import { messages } from "@/lib/messages"
import { formatDuration, formatSiteTime } from "@/lib/time"

type ReviewBarProps = {
  reviewAtMs: number // T
  picture: Picture | undefined // the frame on screen
  loading: boolean // the frame is the previous one, the next is loading
  failed: boolean // the read for T failed
  replayingLabel: number | null // the number of the alarm being replayed; null when review was entered by dragging
  liveAtMs: number | null // the live picture clock, for "ago"
  timeZone: string
  onBackToLive: () => void
}

// Shown in review only. It names the picture on screen, which is older than T inside a feed gap (newer before the
// left end), and holds the one way back to live.
export function ReviewBar({ reviewAtMs, picture, loading, failed, replayingLabel, liveAtMs, timeZone, onBackToLive }: ReviewBarProps) {
  const time = (ms: number) => formatSiteTime(ms, timeZone)
  const { review } = messages
  let parts: string[]
  if (failed) {
    parts = [review.failed(time(reviewAtMs))]
  } else if (!picture || (picture.at_ms === null && loading)) {
    parts = [review.loading(time(reviewAtMs))]
  } else if (picture.at_ms === null) {
    parts = [review.none(time(reviewAtMs))]
  } else if (loading || picture.at_ms === reviewAtMs) {
    parts = [review.at(time(picture.at_ms))]
    // Picture clock on both sides, so it is right at any replay speed.
    if (liveAtMs !== null) parts.push(review.ago(formatDuration(picture.at_ms, liveAtMs)))
    if (loading) parts.push(review.loadingNext)
  } else {
    parts = [review.at(time(picture.at_ms)), review.gap(time(reviewAtMs))] // a feed gap (a save older than T), or T before the left end (the oldest save)
  }

  if (replayingLabel !== null) parts.unshift(review.replaying(replayingLabel))

  return (
    <div className="flex items-center gap-3 rounded-md border border-review bg-surface px-3 py-2 text-sm text-fg shadow-md">
      {/* The tag is inside the status so "Review" is announced with the text, which does not repeat it. */}
      <div role="status" className="flex grow items-center gap-3">
        <span className="shrink-0 rounded-full bg-review/15 px-2 py-0.5 text-xs font-semibold tracking-[0.1em] text-review uppercase">
          {review.tag}
        </span>
        <p>{parts.join(" · ")}</p>
      </div>
      <Button size="sm" className="bg-review text-bg hover:bg-review/85" onClick={onBackToLive}>
        {review.backToLive}
      </Button>
    </div>
  )
}
