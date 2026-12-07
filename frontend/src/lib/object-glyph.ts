import type { ObjectClass } from "@/lib/api/site"

// Each class's glyph, one 14 px box and the same visual weight for all, so a bird is as easy to see as a drone. Three
// are filled and differ by outline (drone diamond, person disc, vehicle wide bar); two are drawn (bird a wing stroke,
// unknown a dashed ring around a dot). In `currentColor`: the map paints them `--object`, the pills `--fg`. Markup,
// not JSX: Leaflet's DivIcon takes an HTML string, and the pill uses the same string, so the two never drift apart.
const SHAPE: Record<ObjectClass, string> = {
  drone: '<path d="M7 1.2 12.8 7 7 12.8 1.2 7Z" fill="currentColor"></path>',
  person: '<circle cx="7" cy="7" r="4.6" fill="currentColor"></circle>',
  vehicle: '<rect x="0.8" y="3.4" width="12.4" height="7.2" rx="1.6" fill="currentColor"></rect>',
  bird:
    '<path d="M1.2 5.2Q4.4 4.2 7 9Q9.6 4.2 12.8 5.2" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round"></path>',
  unknown:
    '<circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2.6 2"></circle>' +
    '<circle cx="7" cy="7" r="1.4" fill="currentColor"></circle>',
}

export const objectGlyph = Object.fromEntries(
  Object.entries(SHAPE).map(([cls, shape]) => [
    cls,
    `<svg viewBox="0 0 14 14" width="100%" height="100%" aria-hidden="true">${shape}</svg>`,
  ]),
) as Record<ObjectClass, string>
