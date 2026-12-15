import type { Block, Page, Settings, Table } from "../ocr/document"

export const formats = ["markdown", "json", "text"] as const
export type Format = (typeof formats)[number]
export const formatNames = { markdown: "Markdown", json: "JSON", text: "Text" }
export const extensions = { markdown: "md", json: "json", text: "txt" }

export function filtered(page: Page, { keepMargins, includeFigures }: Settings): Page {
  const blocks = page.blocks.filter(({ kind }) => {
    if (kind === "header" || kind === "footer") return keepMargins
    if (kind === "figure") return includeFigures
    return true
  })
  return { ...page, blocks }
}

export function tableRows(table: Table) {
  const rows = Array.from({ length: table.rows }, () => Array<string>(table.columns).fill(""))
  for (const cell of table.cells) rows[cell.row][cell.column] = cell.text
  return rows
}

function htmlText(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
}

function tableMarkup(table: Table) {
  const rows = Array.from({ length: table.rows }, () => [] as string[])
  for (const { row, rowSpan, columnSpan, text } of table.cells) {
    const tag = row < table.headerRows ? "th" : "td"
    const rowspan = rowSpan > 1 ? ` rowspan="${rowSpan}"` : ""
    const colspan = columnSpan > 1 ? ` colspan="${columnSpan}"` : ""
    rows[row].push(`<${tag}${rowspan}${colspan}>${htmlText(text)}</${tag}>`)
  }
  return ["<table>", ...rows.map((row) => `  <tr>${row.join("")}</tr>`), "</table>"].join("\n")
}

function escapeMarkdown(text: string) {
  return htmlText(text)
    .replace(/[\\`*_[\]<>~]/g, "\\$&")
    .replace(/^(\s*)(#{1,6}|[-+])(?=\s)/gm, "$1\\$2")
}

function markdownTable(table: Table) {
  // GFM can't express headers on multiple rows or merged cells.
  if (table.headerRows !== 1 || table.cells.some((c) => c.rowSpan > 1 || c.columnSpan > 1))
    return tableMarkup(table)
  const rows = tableRows(table).map((row) =>
    row.map((text) => escapeMarkdown(text).replaceAll("|", "\\|").replaceAll("\n", "<br>")),
  )
  const widths = rows[0].map((_, i) => Math.max(3, ...rows.map((row) => row[i].length)))
  rows.splice(
    1,
    0,
    widths.map((w) => "-".repeat(w)),
  )
  return rows
    .map((row) => `| ${row.map((value, i) => value.padEnd(widths[i])).join(" | ")} |`)
    .join("\n")
}

export function markdown(block: Block): string {
  const text = escapeMarkdown(block.text)
  switch (block.kind) {
    case "heading":
      return `${"#".repeat(block.level)} ${text}`
    case "table":
      return [
        block.table.preface && escapeMarkdown(block.table.preface),
        markdownTable(block.table),
      ]
        .filter(Boolean)
        .join("\n\n")
    case "caption":
      return `*${text}*`
    case "list":
      return text
        .split("\n")
        .map((line) =>
          /^\d+[.)] /.test(line) ? line : `- ${line.replace(/^(?:\\?[-*]|[–▪•◦])\s*/u, "")}`,
        )
        .join("\n")
    case "figure":
      return `![${text}](images/${block.file})`
    case "contents":
    case "form":
      return text.replaceAll("\n", "  \n")
    default:
      return text
  }
}

function plain(block: Block) {
  if (block.kind === "table")
    return [block.table.preface, ...tableRows(block.table).map((row) => row.join("\t"))]
      .filter(Boolean)
      .join("\n")
  if (block.kind === "figure") return `[${block.text}]`
  return block.text
}

export interface Segment {
  index: number
  text: string
}

function json(value: unknown) {
  return JSON.stringify(
    value,
    (_, v: unknown) => (typeof v === "number" ? Number(v.toFixed(3)) : v),
    2,
  )
}

// Keep the segments and the clipboard representation identical. Non-content
// segments (e.g. the JSON envelope) have no matching region on the page.
export function segments(page: Page, format: Format): Segment[] {
  const { blocks, ...metadata } = page
  if (format === "json") {
    const header = `${json(metadata).slice(0, -2)},\n  "blocks": [`
    const body = blocks.map((block, index) => {
      const { kind, text, ...rest } = block
      const content = json({ kind, text, ...rest }).replace(/^/gm, "    ")
      return { index, text: content + (index === blocks.length - 1 ? "" : ",") }
    })
    return [{ index: -1, text: header }, ...body, { index: -2, text: "  ]\n}" }]
  }
  return blocks.map((block, index) => ({
    index,
    text: format === "markdown" ? markdown(block) : plain(block),
  }))
}

export function pageText(page: Page, format: Format): string {
  return segments(page, format)
    .map((item) => item.text)
    .join(format === "json" ? "\n" : "\n\n")
}
export function documentText(pages: Page[], format: Format) {
  if (format === "json") return json({ pages })
  return `${pages
    .map((page) => pageText(page, format))
    .join(format === "markdown" ? "\n\n---\n\n" : "\n\f\n")}\n`
}
