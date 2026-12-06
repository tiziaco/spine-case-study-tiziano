import { useHealth } from "@/lib/api/health"
import { messages } from "@/lib/messages"

// The one screen: map | alarm panel, timeline bar, connection banner. Placeholders for now.
export function OperatorScreen() {
  const health = useHealth()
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
        <section className="grid place-items-center bg-muted text-muted-foreground">{messages.placeholders.map}</section>
        <aside className="border-l p-4 text-muted-foreground">{messages.placeholders.alarms}</aside>
      </main>
      <footer className="border-t px-4 py-4 text-muted-foreground">{messages.placeholders.timeline}</footer>
    </div>
  )
}
