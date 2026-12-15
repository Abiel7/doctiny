import type { Line } from "./document"
import { centerY, groupRows, height, intersection, width } from "./geometry"
import type { Group } from "./layout"

export function reliableGaps(detected: Line[], layer: Line[]) {
  if (!layer.length) return detected
  return detected.filter((line) => {
    // A wide OCR box can enclose a short PDF label such as a list number.
    // Suppress it only when both the text and the position agree.
    const duplicate = layer.some(
      (item) =>
        item.text === line.text &&
        intersection(item.box, line.box) >= 0.75 * width(item.box) * height(item.box),
    )
    if (duplicate) return false
    // Short bits of decoration can look like letters in a complete text layer.
    return (
      layer.length < 4 ||
      line.text.length > 3 ||
      (line.confidence ?? 1) >= 0.85 ||
      width(line.box) > 5 * height(line.box)
    )
  })
}

// A table that continues onto a new page can look like running headers
// beside a column of amounts. Rescue the labels before margin filtering,
// but only when every amount has a corresponding, aligned text row.
function recoverContinuation(groups: Group[], pageHeight: number): Group[] {
  let end = 0
  while (
    groups[end]?.kind === "header" ||
    groups[end]?.kind === "form" ||
    groups[end]?.kind === "table"
  )
    end++
  const top = groups.slice(0, end)
  if (!top.some((g) => g.kind === "header") || !top.some((g) => g.kind !== "header")) return groups
  const rows = groupRows(top.flatMap((g) => g.lines))
  if (rows.length < 3 || rows.some((row) => row.length !== 2)) return groups
  const [label, amount] = rows[0]
  const em = height(label.box)
  for (const [left, right] of rows) {
    if (
      right.box[3] > pageHeight * 0.25 ||
      right.box[0] - left.box[2] < 2 * em ||
      Math.abs(left.box[0] - label.box[0]) > em ||
      Math.abs(right.box[2] - amount.box[2]) > em ||
      !/\p{L}/u.test(left.text) ||
      !/^[−+-]?\d[\d\s.,]*%?$/u.test(right.text)
    )
      return groups
  }
  return [{ kind: "table", lines: rows.flat() }, ...groups.slice(end)]
}

export function refineGroups(groups: Group[], pageHeight: number): Group[] {
  return recoverContinuation(groups, pageHeight).flatMap((group): Group[] => {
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
