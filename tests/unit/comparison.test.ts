import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { evaluate, order, phrase, row, span, tables } from "../../web/src/compare/checks"
import { type Comparison, engines } from "../../web/src/compare/run"
import { cases, suiteIds, thumbnail } from "../../web/src/compare/suites"
import { sampleById } from "../../web/src/documents/samples"

describe("document checks", () => {
  it("keeps Norwegian letters, signs and decimal boundaries significant", () => {
    const text = "**ÅPEN   BY**, Bærum. 17 – 24 timer. −668,70 og −67%. 0,25"
    const values = [
      "Åpen by",
      "Apen by",
      "Baerum",
      "17-24 timer",
      "-668,70",
      "668,70",
      "-668",
      "70",
      "67%",
      "-67%",
      "0,2",
      "0,25",
    ]
    expect(
      evaluate(
        text,
        values.map((v) => phrase(v, v)),
      ),
    ).toEqual([true, false, false, true, true, false, false, false, false, true, false, true])
  })

  it("requires distinct cells in one row and checks the width of a merged header", () => {
    const html =
      '<table><tr><th colspan="2">Direct insurance</th><th>Net</th></tr><tr><td>Office</td><td>42,680</td><td>(4,980)</td></tr><tr><td>Home</td><td>99 50</td><td>80</td></tr></table>'
    expect(
      evaluate(html, [
        span("heading", "Direct insurance", 2),
        span("wrong width", "Direct insurance", 3),
        row("cost", "Office", "42,680", "(4,980)"),
        row("reversed", "Office", "(4,980)", "42,680"),
        row("two rows", "Office", "80"),
        row("same cell", "99", "50"),
        tables(2),
      ]),
    ).toEqual([true, false, true, false, false, false, false])
  })

  it("checks Markdown rows, escaped pipes, literal underscores and reading order", () => {
    const md = "| Name | Count |\n|:---|---:|\n| text\\_simple | 170 |\n| A\\|B | 23 |\n\n## Final"
    expect(
      evaluate(md, [
        tables(1),
        row("extracted", "text_simple", "170"),
        row("escaped", "A|B", "23"),
        row("literal pipe", "A", "B"),
        order("sections", "Name", "170", "Final"),
        order("wrong order", "Final", "170"),
        order("no double counting", "170", "170"),
      ]),
    ).toEqual([true, true, true, false, true, false, false])
  })

  it("does not treat prose containing pipes or pasted HTML as executable content", () => {
    expect(
      evaluate("text | 170\n<img src=x onerror=alert(1)>\n\n| --- | --- |", [tables(1)]),
    ).toEqual([false])
  })
})

describe("saved comparisons", () => {
  const totals = { norway: [47, 48], papers: [15, 15], forms: [14, 16] }
  for (const id of suiteIds) {
    it(`scores the exact ${id} PDF and includes a preview and eight checks per page`, () => {
      const { filename, pages } = sampleById(id)
      const source = readFileSync(join("web/public/samples", filename))
      const result: Comparison = JSON.parse(
        readFileSync(`web/public/evaluations/${id}.json`, "utf8"),
      )
      expect(result.sha256).toBe(createHash("sha256").update(source).digest("hex"))
      expect(result.engines).toEqual(engines)
      expect(cases[id]).toHaveLength(pages)
      for (const [n, { checks }] of cases[id].entries()) {
        expect(
          readFileSync(join("web/public", thumbnail(id, n + 1)))
            .subarray(8, 12)
            .toString(),
        ).toBe("WEBP")
        expect(checks).toHaveLength(8)
        expect(new Set(checks.map((c) => c.label)).size).toBe(checks.length)
      }
      const actual = (["indra", "nano"] as const).map((key) => {
        expect(result[key]).toHaveLength(pages)
        return cases[id]
          .flatMap(({ checks }, i) => evaluate(result[key][i], checks))
          .filter(Boolean).length
      })
      expect(actual).toEqual(totals[id])
    })
  }
})
