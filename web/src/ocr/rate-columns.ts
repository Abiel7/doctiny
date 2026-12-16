import type { Cell, Table } from "./document"

const heading = /^([^%]*%)\s+([^%]+)$/u
const rate = /^([-+\u2212]?\d+(?:[.,]\d+)?\s*%)(?:\s+(.+))?$/u
const date = /\b(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}[./-]\d{1,2}[./-]\d{1,2})\b/u

// The relation model sometimes treats a percentage and the next column's
// effective date as one cell. Require evidence in both the header and body.
export function separateRateColumns(table: Table): Table {
  if (table.columns < 2 || table.headerRows !== 1 || (table.columns + 1) * table.rows > 4096)
    return table
  columns: for (const label of table.cells) {
    if (label.row !== 0) break
    if (label.columnSpan !== 1 || label.rowSpan !== 1) continue
    const title = heading.exec(label.text)
    if (!title) continue
    const parts = new Map<Cell, [string, string]>([[label, [title[1], title[2]]]])
    let evidence = 0
    for (const cell of table.cells) {
      if (!cell.row || cell.column !== label.column || cell.columnSpan !== 1) continue
      const value = rate.exec(cell.text)
      const left = value?.[1] ?? ""
      const right = value ? (value[2] ?? "") : cell.text
      if (right && (!date.test(right) || right.includes("%"))) continue columns
      if (left && right) evidence++
      parts.set(cell, [left, right])
    }
    if (evidence < 2) continue
    const cells = table.cells.flatMap((cell) => {
      if (
        cell.columnSpan > 1 &&
        cell.column <= label.column &&
        cell.column + cell.columnSpan > label.column
      )
        return [{ ...cell, columnSpan: cell.columnSpan + 1 }]
      const split = parts.get(cell)
      if (split)
        return [
          { ...cell, text: split[0] },
          { ...cell, column: cell.column + 1, text: split[1] },
        ]
      return [cell.column > label.column ? { ...cell, column: cell.column + 1 } : cell]
    })
    return { ...table, columns: table.columns + 1, cells }
  }
  return table
}
