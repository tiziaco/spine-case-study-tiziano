import { Button } from "@/components/ui/button"
import type { Picture } from "@/lib/api/picture"
import { messages } from "@/lib/messages"
import { formatDuration, formatSiteTime } from "@/lib/time"

type ReviewBarProps = {
  reviewAtMs: number // T
  picture: Picture | undefined // the frame on screen
  loading: boolean // the frame is the previous one, the next is loading
  failed: boolean // the read for T failed
  liveAtMs: number | null // the live picture clock, for "ago"
  timeZone: string
  onBackToLive: () => void
}

// Shown in review only. It names the picture on screen, which is older than T inside a feed gap, and holds the
// one way back to live.
export function ReviewBar({ reviewAtMs, picture, loading, failed, liveAtMs, timeZone, onBackToLive }: ReviewBarProps) {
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
    parts = [review.at(time(picture.at_ms)), review.gap(time(reviewAtMs))] // a save older than T: a feed gap
  }

  return (
    <div className="flex items-center gap-3 rounded-md border border-amber-500 bg-amber-100 px-3 py-2 text-sm text-amber-950 shadow-md">
      <p role="status" className="grow">
        {parts.join(" · ")}
      </p>
      <Button size="sm" variant="outline" onClick={onBackToLive}>
        {review.backToLive}
      </Button>
    </div>
  )
}
