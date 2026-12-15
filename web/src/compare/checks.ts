/** Small, inspectable assertions over emitted Markdown. Never render the
 * document as HTML or use the other parser as a reference answer. */
export type Check =
  | { kind: "phrase"; label: string; value: string }
  | { kind: "order" | "row"; label: string; values: string[] }
  | { kind: "span"; label: string; value: string; columns: number }
  | { kind: "tables"; label: string; count: number }

export const phrase = (label: string, value: string): Check => ({ kind: "phrase", label, value })
export const order = (label: string, ...values: string[]): Check => ({
  kind: "order",
  label,
  values,
})
export const row = (label: string, ...values: string[]): Check => ({ kind: "row", label, values })
export const span = (label: string, value: string, columns: number): Check => ({
  kind: "span",
  label,
  value,
  columns,
})
export const tables = (count: number): Check => ({
  kind: "tables",
  label: count === 1 ? "Structured table" : "Separate tables",
  count,
})

export function expected(check: Check) {
  switch (check.kind) {
    case "phrase":
      return check.value
    case "row":
      return check.values.join("  ·  ")
    case "order":
      return check.values.join("  →  ")
    case "span":
      return `${check.value} over ${check.columns} columns`
    case "tables":
      return `At least ${check.count} ${check.count === 1 ? "table" : "tables"} in Markdown or HTML`
  }
}

function normalize(text: string) {
  return text
    .normalize("NFKC")
    .replace(/<\/?(?:table|thead|tbody|tfoot|tr|td|th|p|strong|em|b|i|br|sup|sub)\b[^>]*>/gi, " ")
    .replace(/&(?:nbsp|#160);/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\\([\\_*[\]|#`])/g, "$1")
    .replace(/[*`]/g, "")
    .replace(/(\d)\s*[–—]\s*(?=\d)/gu, "$1-")
    .replace(/(\d)\s+-\s+(?=\d)/gu, "$1-")
    .replace(/[–—−]/gu, "-")
    .replace(/\s+/gu, " ")
    .trim()
    .toLowerCase()
}

// Match whole words and values. A substring of a longer number (or a
// positive number inside a negative amount) must not earn a match.
function locate(haystack: string, value: string, from = 0) {
  const needle = normalize(value)
  if (!needle) return -1
  let i = from
  while (i < haystack.length) {
    const at = haystack.indexOf(needle, i)
    if (at < 0) return -1
    const end = at + needle.length
    const before = haystack[at - 1] ?? "",
      after = haystack[end] ?? ""
    const startBound =
      /[\p{L}\p{N}]/u.test(before) ||
      (/^\d/.test(needle) &&
        (before === "-" || (/[.,]/.test(before) && /\d/.test(haystack[at - 2]))))
    const endBound =
      /[\p{L}\p{N}]/u.test(after) ||
      (/\d$/.test(needle) && /[.,]/.test(after) && /\d/.test(haystack[end + 1]))
    if (!startBound && !endBound) return end
    i = at + 1
  }
  return -1
}

type Grid = { rows: string[][]; spans: { text: string; columns: number }[] }
function grids(markdown: string): Grid[] {
  const result: Grid[] = []
  for (const table of markdown.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)) {
    const grid: Grid = { rows: [], spans: [] }
    for (const record of table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells: string[] = []
      for (const cell of record[1].matchAll(/<t[dh]\b([^>]*)>([\s\S]*?)<\/t[dh]>/gi)) {
        const value = normalize(cell[2])
        cells.push(value)
        const columns = Number(cell[1].match(/\bcolspan\s*=\s*["']?(\d+)/i)?.[1])
        if (columns > 1) grid.spans.push({ text: value, columns })
      }
      if (cells.length) grid.rows.push(cells)
    }
    if (grid.rows.length > 1) result.push(grid)
  }
  const lines = markdown.split(/\r?\n/)
  const split = (line: string) =>
    line
      .trim()
      .replace(/^\||(?<!\\)\|$/g, "")
      .split(/(?<!\\)\|/)
      .map(normalize)
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].includes("|") || !lines[i - 1].includes("|")) continue
    const separator = split(lines[i])
    if (separator.length < 2 || !separator.every((s) => /^:?-+:?$/.test(s))) continue
    const rows = [split(lines[i - 1])]
    while (i + 1 < lines.length && lines[i + 1].includes("|")) rows.push(split(lines[++i]))
    if (rows.length > 1) result.push({ rows, spans: [] })
  }
  return result
}

export function evaluate(markdown: string, checks: Check[]) {
  const content = normalize(markdown)
  const tables = grids(markdown)
  return checks.map((check) => {
    switch (check.kind) {
      case "phrase":
        return locate(content, check.value) >= 0
      case "order": {
        let cursor = 0
        for (const value of check.values) {
          cursor = locate(content, value, cursor)
          if (cursor < 0) return false
        }
        return true
      }
      case "row":
        return tables.some((table) =>
          table.rows.some((cells) => {
            let next = 0
            for (const value of check.values) {
              while (next < cells.length && locate(cells[next], value) < 0) next++
              if (next >= cells.length) return false
              next++
            }
            return true
          }),
        )
      case "tables":
        return tables.length >= check.count
      case "span":
        return tables.some((t) =>
          t.spans.some((s) => s.columns === check.columns && locate(s.text, check.value) >= 0),
        )
      default:
        throw new Error("Unknown check.")
    }
  })
}
