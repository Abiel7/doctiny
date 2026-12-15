import type { Cell, Line, Table, Word } from "./document"
import { centerX, centerY, groupRows, mean, median, union } from "./geometry"
import type { Surface } from "./raster"
import { betweenGroups, clusters } from "./relations"
import { ruledGrid } from "./ruled-grid"
import { floats, load } from "./runtime"
import { tableInput } from "./table-features"

function spans(matrix: Float32Array, n: number, centers: number[]) {
  const bands = clusters(matrix, n).sort(
    (a, b) => median(a.map((i) => centers[i])) - median(b.map((i) => centers[i])),
  )
  const ranges = centers.map((_, i) => {
    const own = bands.findIndex((group) => group.includes(i))
    const matches = (band: number) => mean(bands[band].map((j) => matrix[i * n + j])) > 0
    let start = own,
      end = own
    while (start > 0 && matches(start - 1)) start--
    while (end + 1 < bands.length && matches(end + 1)) end++
    return { start, span: end - start + 1 }
  })
  return { total: bands.length, ranges }
}

export function decodeTable(words: Word[], pair: Float32Array, tags: Float32Array): Table | null {
  const n = words.length
  // The relation model can mark captions or notes outside the table.
  // Keep that text separately so it doesn't become a spurious row.
  const kept: number[] = []
  const outside: Word[] = []
  for (let i = 0; i < n; i++) {
    if (tags[2 * i + 1] > 0) outside.push(words[i])
    else kept.push(i)
  }
  if (kept.length < 2) return null
  const same = new Float32Array(kept.length ** 2)
  for (const [i, a] of kept.entries()) {
    for (const [j, b] of kept.entries()) same[i * kept.length + j] = pair[a * n + b]
  }
  const groups = clusters(same, kept.length).map((ids) => ids.map((id) => kept[id]))
  if (groups.length < 2) return null
  const boxes = groups.map((group) => union(group.map((i) => words[i].box)))
  const relations = (index: number) =>
    betweenGroups(pair.subarray(index * n * n, (index + 1) * n * n), n, groups)
  const rows = spans(relations(1), groups.length, boxes.map(centerY))
  const columns = spans(relations(2), groups.length, boxes.map(centerX))
  if (rows.total < 2 || columns.total < 2 || rows.total * columns.total > 4096) return null
  const heads = new Set<number>()
  const proposals = groups
    .map((group, i) => {
      const { start: row, span: rowSpan } = rows.ranges[i]
      const { start: column, span: columnSpan } = columns.ranges[i]
      if (mean(group.map((j) => tags[j * 2])) > 0) heads.add(row)
      const text = groupRows(group.map((j) => words[j]))
        .flat()
        .map((w) => w.text)
        .join(" ")
      return { row, column, rowSpan, columnSpan, text }
    })
    .sort((a, b) => a.row - b.row || a.column - b.column)
  let headerRows = 0
  while (headerRows < rows.total - 1 && heads.has(headerRows)) headerRows++
  const cells = resolveGrid(proposals, rows.total, columns.total, headerRows)
  const preface = groupRows(outside)
    .map((row) => row.map((word) => word.text).join(" "))
    .join("\n")
  return {
    rows: rows.total,
    columns: columns.total,
    headerRows,
    cells,
    ...(preface ? { preface } : {}),
  }
}

// Preserve every word when two predicted spans intersect. Keep a free
// anchor as one cell, or join the text at the anchor already occupying it.
// Fill genuine holes to stop HTML renderers shifting later values left.
export function resolveGrid(proposals: Cell[], rows: number, columns: number, headerRows: number) {
  const occupied = new Map<number, Cell>()
  const cells: Cell[] = []
  const counts = new Uint16Array(rows)
  for (const cell of proposals) for (let r = cell.row; r < cell.row + cell.rowSpan; r++) counts[r]++
  for (const proposal of proposals) {
    const cell = { ...proposal }
    const { row, column } = cell
    if (
      columns >= 3 &&
      row >= headerRows &&
      counts[row] === 1 &&
      cell.rowSpan === 1 &&
      column > 0 &&
      /\p{L}/u.test(cell.text)
    ) {
      cell.column = 0
      cell.columnSpan = columns
    }
    const anchor = row * columns + cell.column
    const previous = occupied.get(anchor)
    if (previous) {
      previous.text += ` ${cell.text}`
      continue
    }
    let overlap = false
    for (let y = 0; y < cell.rowSpan; y++)
      for (let x = 0; x < cell.columnSpan; x++)
        if (occupied.has(anchor + y * columns + x)) overlap = true
    if (overlap) {
      cell.columnSpan = 1
      cell.rowSpan = 1
    }
    for (let y = 0; y < cell.rowSpan; y++)
      for (let x = 0; x < cell.columnSpan; x++) occupied.set(anchor + y * columns + x, cell)
    cells.push(cell)
  }
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      if (!occupied.has(row * columns + column))
        cells.push({ row, column, rowSpan: 1, columnSpan: 1, text: "" })
    }
  }
  return cells.sort((a, b) => a.row - b.row || a.column - b.column)
}

// Dense, regular grids also have a reliable geometry-only representation. Use it
// when the model predicts overlapping cells or the pair matrix would be too large.
export function regularGrid(lines: Line[]): Table | null {
  const rows = groupRows(lines)
  const cols = rows[0]?.length
  if (rows.length < 2 || cols < 2 || rows.some((row) => row.length !== cols)) return null
  return {
    rows: rows.length,
    columns: cols,
    headerRows: 1,
    cells: rows.flatMap((cells, row) =>
      cells.map(({ text }, column) => ({ row, column, rowSpan: 1, columnSpan: 1, text })),
    ),
  }
}

export async function reconstruct(page: Surface, gray: Uint8Array, lines: Line[]) {
  const words = lines.flatMap((line) => line.words)
  const fallback = regularGrid(lines)
  if (words.length < 2 || words.length > 384)
    return ruledGrid(gray, page.width, lines, 1) ?? fallback
  const [model, input] = await Promise.all([load("rel"), tableInput(page, gray, lines)])
  const { pair, tag } = await model.run(input)
  const prediction = decodeTable(words, floats(pair), floats(tag))
  const ruled = ruledGrid(gray, page.width, lines, prediction?.headerRows ?? 1)
  if (ruled) return ruled
  if (
    fallback &&
    prediction &&
    (prediction.preface ||
      prediction.cells.some((cell) => !cell.text) ||
      prediction.cells.length !== lines.length) &&
    prediction.rows === fallback.rows &&
    prediction.columns === fallback.columns
  )
    return fallback
  return prediction ?? fallback
}
