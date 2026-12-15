import type { Line } from "./document"
import { centerY, height, width } from "./geometry"
import type { Group } from "./layout"

export function reliableGaps(detected: Line[], layer: Line[]) {
  if (layer.length < 4) return detected
  // Tiny vector logos and short bits of decoration can look like a few letters
  // in otherwise complete text layers. Keep full lines and confident short reads.
  return detected.filter(
    (l) => l.text.length > 3 || (l.confidence ?? 1) >= 0.85 || width(l.box) > 5 * height(l.box),
  )
}

export function refineGroups(groups: Group[], pageHeight: number): Group[] {
  return groups.flatMap((group): Group[] => {
    if (
      group.kind === "paragraph" &&
      /^(?:Fig(?:ure)?\.?|Table)\s+\d+[.:\s]/i.test(group.lines[0].text)
    ) {
      return [{ kind: "caption", lines: group.lines }]
    }
    if (group.kind !== "table" || group.lines.length < 2) return [group]
    const last = group.lines[group.lines.length - 1]
    const previous = group.lines[group.lines.length - 2]
    const separated = last.box[1] - previous.box[3] > 1.5 * height(last.box)
    if (
      separated &&
      centerY(last.box) > 0.92 * pageHeight &&
      /^(?:page\s+)?\d+(?:\s*(?:of|\/)\s*\d+)?$/i.test(last.text)
    ) {
      return [
        { kind: "table", lines: group.lines.slice(0, -1) },
        { kind: "footer", lines: [last] },
      ]
    }
    return [group]
  })
}
