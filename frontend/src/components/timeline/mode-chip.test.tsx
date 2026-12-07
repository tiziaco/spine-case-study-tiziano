import { render, screen } from "@testing-library/react"
import { expect, it } from "vitest"

import { messages } from "@/lib/messages"
import { formatSiteTime } from "@/lib/time"

import { ModeChip } from "./mode-chip"

const TZ = "Europe/Berlin"
const LIVE = 1_792_889_958_000
const T = 1_792_889_700_000

it("says Live with the live picture clock", () => {
  render(<ModeChip liveAtMs={LIVE} reviewAtMs={null} timeZone={TZ} />)
  const chip = screen.getByText(messages.mode.live).parentElement!
  expect(chip).toHaveTextContent(formatSiteTime(LIVE, TZ))
  expect(chip).toHaveClass("text-ok")
})

it("says Review with T, in blue", () => {
  render(<ModeChip liveAtMs={LIVE} reviewAtMs={T} timeZone={TZ} />)
  const chip = screen.getByText(messages.mode.review).parentElement!
  expect(chip).toHaveTextContent(formatSiteTime(T, TZ))
  expect(chip).not.toHaveTextContent(formatSiteTime(LIVE, TZ))
  expect(chip).toHaveClass("text-review")
})

it("says only Live with no clock", () => {
  render(<ModeChip liveAtMs={null} reviewAtMs={null} timeZone={null} />)
  expect(screen.getByText(messages.mode.live).parentElement).toHaveTextContent(/^Live$/)
})
