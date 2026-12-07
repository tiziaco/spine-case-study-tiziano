// What the operator is pointing at, shared by the list, the sensors popover and the map: an alarm (its row, card or
// pin) or a sensor (its popover row). The screen owns it; null when nothing is.
export type Highlight = { kind: "alarm" | "sensor"; id: string } | null
