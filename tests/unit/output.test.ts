import { describe, expect, it } from "vitest"
import { baseName, exportDocument } from "../../web/src/documents/export"
import {
  documentText,
  filtered,
  markdown,
  pageText,
  segments,
} from "../../web/src/documents/output"
import { type Block, defaults, type Page, type Table } from "../../web/src/ocr/document"

const region = { box: [0, 10, 20, 30], lines: [] } satisfies Pick<Block, "box" | "lines">
const table: Table = {
  columns: 2,
  rows: 2,
  headerRows: 1,
  cells: ["Name", "Value", "x|y", "10"].map((text, i) => ({
    row: Math.floor(i / 2),
    column: i % 2,
    rowSpan: 1,
    columnSpan: 1,
    text,
  })),
}
const grid: Block = { ...region, kind: "table", table, text: "Name Value x|y 10" }
const page: Page = {
  number: 1,
  width: 220,
  height: 350,
  source: "pdf",
  rotation: 0,
  elapsedMs: 15,
  blocks: [
    { ...region, kind: "header", text: "Repeating" },
    { ...region, kind: "heading", level: 1, text: "Notes" },
    { ...region, kind: "figure", text: "Figure 1", file: "page-1-figure-1.png" },
    { ...region, kind: "paragraph", text: 'A "quotation" and a backslash \\' },
    grid,
    { ...region, kind: "footer", text: "1 / 4" },
  ],
}

describe("output formats", () => {
  it("keeps the raw layout intact across settings changes", () => {
    expect(filtered(page, defaults).blocks).toHaveLength(4)
    expect(
      filtered(page, { ...defaults, keepMargins: true, includeFigures: false }).blocks,
    ).toHaveLength(5)
    expect(page.blocks).toHaveLength(6)
  })
  it("round-trips JSON on the clipboard even when the page is empty", () => {
    for (const p of [page, { ...page, blocks: [] }]) {
      expect(JSON.parse(pageText(p, "json"))).toEqual(p)
      expect(JSON.parse(documentText([p], "json"))).toEqual({ pages: [p] })
      expect(segments(p, "json").filter((item) => item.index >= 0)).toHaveLength(p.blocks.length)
    }
  })
  it("uses GFM for a regular grid and keeps pipes inside a cell", () => {
    const result = markdown(grid)
    expect(result).toContain("x\\|y")
    expect(result.split("\n")).toHaveLength(3)
    expect(result.split("\n")[1]).toMatch(/^\| -+ \| -+ \|$/)
  })
  it("keeps merged cells and escapes unsafe document text in HTML", () => {
    const merged: Table = {
      ...table,
      cells: [
        { row: 0, column: 0, rowSpan: 1, columnSpan: 2, text: "<A&B>" },
        ...table.cells.slice(2),
      ],
    }
    const result = markdown({ ...grid, table: merged })
    expect(result).toContain('<th colspan="2">&lt;A&amp;B&gt;</th>')
    expect(result).toContain("<td>x|y</td>")
  })
  it("keeps document-provided links and HTML inert in Markdown", () => {
    const result = markdown({
      ...region,
      kind: "paragraph",
      text: "![load](https://example.org) <img src=x>",
    })
    expect(result).not.toContain("![load](")
    expect(result).not.toContain("<img")
    expect(markdown({ ...region, kind: "list", text: "• Alpha\n- Beta\n* Gamma" })).toBe(
      "- Alpha\n- Beta\n- Gamma",
    )
  })
  it("exports every page with the expected separator and suffix", async () => {
    const clean = filtered(page, { ...defaults, includeFigures: false })
    const md = await exportDocument("my.report.pdf", [clean, clean], [], "markdown")
    expect(md.name).toEqual("my.report.md")
    expect(await md.text()).toContain("\n\n---\n\n# Notes")
    const plain = await exportDocument("report.pdf", [page, page], [], "text")
    expect(await plain.text()).toContain("Name\tValue\nx|y\t10")
    expect(await plain.text()).toContain("\f")
    expect(baseName("../part:one.pdf")).not.toMatch(/[/:]/)
  })
})
