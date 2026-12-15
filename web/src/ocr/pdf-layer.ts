import type { Box, Line, Word } from "./document"
import { clamp, groupRows, height, union, width } from "./geometry"

export interface Run extends Word {
  rtl: boolean
}

function wordsOf({ text, box, rtl }: Run): Word[] {
  const words: Word[] = []
  for (const match of text.matchAll(/\S+/gu)) {
    const start = match.index / text.length
    const end = (match.index + match[0].length) / text.length
    words.push({
      text: match[0],
      box: [
        box[0] + width(box) * (rtl ? 1 - end : start),
        box[1],
        box[0] + width(box) * (rtl ? 1 - start : end),
        box[3],
      ],
    })
  }
  return words
}

export function combineRuns(runs: Run[]) {
  const lines: Line[] = []
  for (const row of groupRows(runs)) {
    let previous: Line | undefined
    const rtl = row.some((run) => run.rtl)
    if (rtl) row.reverse()
    for (const run of row) {
      const { box, text } = run
      const gap = previous ? (rtl ? previous.box[0] - box[2] : box[0] - previous.box[2]) : Infinity
      const em = height(box)
      if (
        previous &&
        gap < em * 0.95 &&
        gap >= -em * 0.4 &&
        Math.abs(height(previous.box) - em) < em * 0.45
      ) {
        previous.text += (gap > 0.1 * em ? " " : "") + text
        previous.box = union([previous.box, box])
        previous.words.push(...wordsOf(run))
      } else {
        previous = { box, text, confidence: null, words: wordsOf(run) }
        lines.push(previous)
      }
    }
  }
  return lines
}

// PDF.js reports three corners of each painted image in normalized page units.
export function figureBounds(coordinates: unknown, w: number, h: number): Box[] {
  if (!ArrayBuffer.isView(coordinates) || coordinates instanceof DataView) return []
  if (!("length" in coordinates) || typeof coordinates.length !== "number") return []
  const values: number[] = []
  for (let i = 0; i < coordinates.length; i++) {
    const value: unknown = Reflect.get(coordinates, i)
    if (typeof value !== "number" || !Number.isFinite(value)) return []
    values.push(value)
  }
  const boxes: Box[] = []
  for (let i = 0; i + 5 < values.length; i += 6) {
    const [a, b, c, d, e, f] = values.slice(i, i + 6)
    const xs = [a, c, e, c + e - a],
      ys = [b, d, f, d + f - b]
    const box: Box = [
      clamp(Math.min(...xs), 0, 1) * w,
      clamp(Math.min(...ys), 0, 1) * h,
      clamp(Math.max(...xs), 0, 1) * w,
      clamp(Math.max(...ys), 0, 1) * h,
    ]
    const area = (width(box) * height(box)) / (w * h)
    if (area >= 0.01 && area < 0.8) boxes.push(box)
  }
  return boxes
}
