import { expect, it } from "vitest"
import { tableRows } from "../../web/src/documents/output"
import type { Table } from "../../web/src/ocr/document"
import { separateRateColumns } from "../../web/src/ocr/rate-columns"

function grid(heading: string, ...values: string[]): Table {
  const rows = [heading, ...values]
  return {
    columns: 3,
    rows: rows.length,
    headerRows: 1,
    cells: rows.flatMap((value, row) =>
      [row ? "Item" : "Name", value, row ? "100" : "Total"].map((text, column) => ({
        row,
        column,
        text,
        rowSpan: 1,
        columnSpan: 1,
      })),
    ),
  }
}

it("keeps signs, dates, holes and following columns in their own positions", () => {
  const input = grid(
    "Change % Effective",
    "-0.25% From 2028-05-01",
    "+12,5 % 4/9/27",
    "2%",
    "Until 5.6.2032",
    "",
  )
  const result = separateRateColumns(input)
  expect(tableRows(result)).toEqual([
    ["Name", "Change %", "Effective", "Total"],
    ["Item", "-0.25%", "From 2028-05-01", "100"],
    ["Item", "+12,5 %", "4/9/27", "100"],
    ["Item", "2%", "", "100"],
    ["Item", "", "Until 5.6.2032", "100"],
    ["Item", "", "", "100"],
  ])
  expect(input.columns).toBe(3)
  expect(separateRateColumns(result)).toBe(result)
})

it("requires an unambiguous header and repeated rate/date evidence", () => {
  for (const table of [
    grid("Share % of total", "20% retail", "80% wholesale"),
    grid("Rate %", "20% until 1/1/27", "10% until 2/1/27"),
    grid("Change % Effective", "5% 2027-01-10", "6%"),
    grid("Change % Effective", "5% 2027-01-10", "6% 2027-01-11", "Other"),
    { ...grid("Change % Effective", "5% 2027-01-10", "6% 2027-01-11"), headerRows: 2 },
  ])
    expect(separateRateColumns(table)).toBe(table)
})

it("uses logical columns when an earlier header spans two prices", () => {
  const input = grid("Change % Effective", "1% as of 1/2/27", "2% as of 1/2/28")
  for (const cell of input.cells) {
    if (cell.column) cell.column++
    else cell.columnSpan = 2
  }
  input.columns = 4
  const result = separateRateColumns(input)
  expect(result.columns).toBe(5)
  expect(result.cells[0].columnSpan).toBe(2)
  expect(tableRows(result)[1]).toEqual(["Item", "", "1%", "as of 1/2/27", "100"])
})
