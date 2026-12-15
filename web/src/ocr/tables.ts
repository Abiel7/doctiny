import type { Line, Table, Word } from "./document"
import { centerX, centerY, groupRows, mean, median, union } from "./geometry"
import type { Surface } from "./raster"
import { betweenGroups, clusters } from "./relations"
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
  const groups = clusters(pair.subarray(0, n * n), n)
  if (groups.length < 2) return null
  const boxes = groups.map((group) => union(group.map((i) => words[i].box)))
  const relations = (index: number) =>
    betweenGroups(pair.subarray(index * n * n, (index + 1) * n * n), n, groups)
  const rows = spans(relations(1), groups.length, boxes.map(centerY))
  const columns = spans(relations(2), groups.length, boxes.map(centerX))
  if (rows.total < 2 || columns.total < 2 || rows.total * columns.total > 4096) return null
  const heads = new Set<number>()
  const cells = groups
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
  const occupied = new Set<number>()
  for (const cell of cells) {
    for (let i = 0; i < cell.rowSpan; i++) {
      for (let j = 0; j < cell.columnSpan; j++) {
        const position = (cell.row + i) * columns.total + cell.column + j
        if (occupied.has(position)) return null
        occupied.add(position)
      }
    }
  }
  let headerRows = 0
  while (headerRows < rows.total - 1 && heads.has(headerRows)) headerRows++
  return { rows: rows.total, columns: columns.total, headerRows, cells }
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
  if (words.length < 2 || words.length > 384) return fallback
  const [model, input] = await Promise.all([load("rel"), tableInput(page, gray, lines)])
  const { pair, tag } = await model.run(input)
  const prediction = decodeTable(words, floats(pair), floats(tag))
  if (
    fallback &&
    prediction &&
    prediction.cells.length !== lines.length &&
    prediction.rows === fallback.rows &&
    prediction.columns === fallback.columns
  )
    return fallback
  return prediction ?? fallback
}
