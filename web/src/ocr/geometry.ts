import type { Box, Word } from "./document"

export function union(boxes: Box[]): Box {
  const bounds: Box = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x0, y0, x1, y1] of boxes) {
    bounds[0] = Math.min(bounds[0], x0)
    bounds[1] = Math.min(bounds[1], y0)
    bounds[2] = Math.max(bounds[2], x1)
    bounds[3] = Math.max(bounds[3], y1)
  }
  return bounds
}
export const width = (b: Box) => b[2] - b[0]
export const height = (b: Box) => b[3] - b[1]
export const centerX = (b: Box) => (b[0] + b[2]) / 2
export const centerY = (b: Box) => (b[1] + b[3]) / 2
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
export const align = (n: number, step: number) => Math.ceil(n / step) * step
export const mean = (values: number[]) => values.reduce((sum, n) => sum + n, 0) / values.length
export function median(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

export function intersection(a: Box, b: Box) {
  return (
    Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
    Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
  )
}

export function groupRows<T extends Word>(items: T[]): T[][] {
  if (!items.length) return []
  let rowCenter = 0
  const tolerance = median(items.map(({ box }) => height(box))) * 0.52
  const rows: T[][] = []
  for (const item of items.toSorted((a, b) => centerY(a.box) - centerY(b.box))) {
    const row = rows.at(-1)
    const y = centerY(item.box)
    if (row && Math.abs(y - rowCenter) < tolerance) {
      row.push(item)
      rowCenter += (y - rowCenter) / row.length
    } else {
      rows.push([item])
      rowCenter = y
    }
  }
  return rows.map((row) => row.sort((a, b) => a.box[0] - b.box[0]))
}
