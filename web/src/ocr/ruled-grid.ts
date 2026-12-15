import type { Box, Cell, Line, Table, Word } from "./document"
import { centerX, centerY, groupRows, height, median, union, width } from "./geometry"

// Thin, continuous rules in a digital PDF give stronger evidence than
// predicted cell joins. Reject ambiguous grids and keep the model output.
interface Axis {
  rules: number[]
  edge: (index: number, start: number, end: number) => boolean | null
}

function axis(
  gray: Uint8Array,
  stride: number,
  box: Box,
  em: number,
  vertical: boolean,
): Axis | null {
  const [a, lo, b, hi] = vertical ? box : [box[1], box[0], box[3], box[2]]
  const limit = vertical ? stride : gray.length / stride
  const scan = (at: number, start: number, end: number, candidate = false) => {
    let run = 0,
      longest = 0,
      ink = 0
    const step = vertical ? stride : 1
    let pos = vertical ? start * stride + at : at * stride + start
    for (let k = start; k < end; k++, pos += step) {
      run = gray[pos] < 164 ? run + 1 : 0
      if (run) ink++
      if (run > longest) longest = run
    }
    // Include long but interrupted separators as candidates. The stricter
    // segment test below can then reject them instead of merging whole rows.
    if (candidate && ink > 0.7 * (end - start) && longest > 0.18 * (end - start))
      return ink / (end - start)
    return longest / (end - start)
  }
  const rules: number[] = []
  const stop = Math.min(limit, Math.ceil(b + 3 * em))
  let previous = -2,
    start = 0,
    best = 0
  for (let p = Math.max(0, Math.floor(a - 3 * em)); p < stop; p++) {
    const score = scan(p, Math.floor(lo), Math.ceil(hi), true)
    if (score < 0.44) continue
    if (previous + 1 !== p) {
      start = p
      best = score
      rules.push(p)
    } else if (score > best) {
      rules[rules.length - 1] = p
      best = score
    }
    if (p - start > em * 0.35) return null
    previous = p
  }
  const left = rules.findLastIndex((v) => v <= a)
  const right = rules.findIndex((v) => v >= b)
  if (left < 0 || right - left < 2) return null
  const selected = rules.slice(left, right + 1)
  if (selected.some((v, i) => i > 0 && v - selected[i - 1] < 0.7 * em)) return null
  return {
    rules: selected,
    edge(index, start, end) {
      const inset = Math.max(1, Math.round(Math.min((end - start) * 0.14, em * 0.25)))
      const coverage = scan(selected[index], start + inset, end - inset)
      return coverage > 0.86 ? true : coverage < 0.28 ? false : null
    },
  }
}

interface GridCell extends Cell {
  words: Word[]
}

// Follow the perimeter of each cell. A partial or L-shaped merge would
// misplace content, so require every interior and exterior edge to agree.
function rectangles(x: Axis, y: Axis) {
  const columns = x.rules.length - 1
  const rows = y.rules.length - 1
  if (rows * columns > 4096) return null
  const h = y.rules.map((_, i) => x.rules.slice(1).map((v, j) => y.edge(i, x.rules[j], v)))
  const v = y.rules.slice(1).map((end, i) => x.rules.map((_, j) => x.edge(j, y.rules[i], end)))
  const slots: GridCell[][] = Array.from({ length: rows }, () => [])
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      if (slots[row][column]) continue
      let right = column + 1,
        bottom = row + 1
      while (right < columns && v[row][right] === false) right++
      while (bottom < rows && h[bottom][column] === false) bottom++
      const cell: GridCell = {
        row,
        column,
        columnSpan: right - column,
        rowSpan: bottom - row,
        words: [],
        text: "",
      }
      for (let r = row; r < bottom; r++) {
        for (let c = column; c < right; c++) {
          if (
            slots[r][c] ||
            h[r][c] !== (r === row) ||
            v[r][c] !== (c === column) ||
            h[r + 1][c] !== (r + 1 === bottom) ||
            v[r][c + 1] !== (c + 1 === right)
          )
            return null
          slots[r][c] = cell
        }
      }
    }
  }
  return slots
}

function band(rules: number[], value: number) {
  return rules.findIndex((v) => v > value) - 1
}

function text(words: Word[]) {
  return groupRows(words)
    .map((row) =>
      row
        .map((word, i) => {
          if (!i) return word.text
          const prev = row[i - 1]
          // Keep a superscript with its base while preserving word spaces.
          const tight = word.box[0] - prev.box[2] < 0.1 * height(word.box)
          return (tight && height(word.box) < 0.8 * height(prev.box) ? "" : " ") + word.text
        })
        .join(""),
    )
    .join(" ")
}

// A tall row can contain several records with no horizontal separator.
// Split only on repeated, aligned numeric columns, never on wrapped prose.
function subdivisions(lines: Line[], columns: number[]) {
  const anchors = groupRows(lines).flatMap((group) => {
    const occupied = new Set(
      group
        .filter((l) => /^[−+-]?\d+(?:[.,]\d+)?%?$/u.test(l.text))
        .map((l) => band(columns, centerX(l.box))),
    )
    if (occupied.size < 2) return []
    return [{ occupied, y: median(group.map((l) => centerY(l.box))) }]
  })
  if (anchors.length < 2) return []
  const shared = [...anchors[0].occupied].filter((i) => anchors.every((a) => a.occupied.has(i)))
  if (shared.length < 2) return []
  return anchors.slice(1).map(({ y }, i) => (anchors[i].y + y) / 2)
}

export function ruledGrid(
  gray: Uint8Array,
  stride: number,
  lines: Line[],
  headerRows: number,
): Table | null {
  if (lines.length < 4 || lines.some((l) => l.confidence !== null || !l.words.length)) return null
  const box = union(lines.map((l) => l.box))
  const em = median(lines.map((l) => height(l.box)))
  if (!(em > 2) || width(box) < em * 5 || height(box) < em * 2) return null
  const x = axis(gray, stride, box, em, true)
  if (!x) return null
  const y = axis(gray, stride, box, em, false)
  if (!y) return null
  const slots = rectangles(x, y)
  if (!slots) return null
  const byRow: Line[][] = slots.map(() => [])
  for (const line of lines) {
    const row = band(y.rules, centerY(line.box))
    if (!byRow[row]) return null
    byRow[row].push(line)
    for (const w of line.words) {
      const slot = slots[band(y.rules, centerY(w.box))]?.[band(x.rules, centerX(w.box))]
      if (!slot) return null
      slot.words.push(w)
    }
  }
  const cells: Cell[] = []
  let rows = 0
  for (const [i, row] of slots.entries()) {
    const split =
      i >= headerRows && row.every((cell) => cell.rowSpan === 1 && cell.columnSpan === 1)
        ? subdivisions(byRow[i], x.rules)
        : []
    for (let part = 0; part <= split.length; part++) {
      for (const cell of new Set(row)) {
        if (cell.row !== i) continue
        const { column, columnSpan, rowSpan } = cell
        const words = split.length
          ? cell.words.filter(
              (w) =>
                centerY(w.box) >= (split[part - 1] ?? -Infinity) &&
                centerY(w.box) < (split[part] ?? Infinity),
            )
          : cell.words
        cells.push({ row: rows, column, columnSpan, rowSpan, text: text(words) })
      }
      rows++
    }
  }
  if (rows * slots[0].length > 4096 || cells.filter((c) => c.text).length < cells.length / 3)
    return null
  return { cells, rows, columns: slots[0].length, headerRows: Math.min(headerRows, rows - 1) }
}
