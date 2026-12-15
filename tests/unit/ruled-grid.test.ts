import { describe, expect, it } from "vitest"
import type { Box, Line } from "../../web/src/ocr/document"
import { type Group, listText } from "../../web/src/ocr/layout"
import { refineGroups, reliableGaps } from "../../web/src/ocr/refine"
import { ruledGrid } from "../../web/src/ocr/ruled-grid"

function entry(text: string, x: number, y: number, w = 20): Line {
  const box: Box = [x, y, x + w, y + 10]
  return { text, box, words: [{ text, box }], confidence: null }
}

function paper() {
  const stride = 200
  const gray = new Uint8Array(stride * 160).fill(255)
  function across(y: number, from = 10, to = 190) {
    gray.fill(0, y * stride + from, y * stride + to + 1)
  }
  function down(x: number, from = 10, to = 130) {
    for (let y = from; y <= to; y++) gray[y * stride + x] = 0
  }
  for (const x of [10, 70, 190]) down(x)
  for (const y of [10, 70, 100, 130]) across(y)
  return { gray, stride, across, down }
}

describe("ruled PDF tables", () => {
  const headings = [
    entry("Service", 15, 35),
    entry("Fees", 120, 20),
    entry("A", 80, 50),
    entry("B", 150, 50),
  ]
  const body = [
    entry("First", 15, 80),
    entry("25", 80, 80),
    entry("30", 150, 80),
    entry("Next", 15, 110),
    entry("40", 80, 110),
    entry("45", 150, 110),
  ]
  it("recovers real two-level headers without duplicating labels", () => {
    const { gray, stride, across, down } = paper()
    across(40, 70)
    down(130, 40)
    const table = ruledGrid(gray, stride, [...headings, ...body], 2)
    expect(table).toMatchObject({ rows: 4, columns: 3, headerRows: 2 })
    expect(table?.cells.slice(0, 4)).toMatchObject([
      { text: "Service", rowSpan: 2, columnSpan: 1 },
      { text: "Fees", rowSpan: 1, columnSpan: 2 },
      { text: "A", column: 1, row: 1 },
      { text: "B", column: 2, row: 1 },
    ])
    expect(table?.cells.slice(4).map((c) => c.text)).toEqual(body.map((w) => w.text))
  })
  it("keeps wrapped notes together and separates two numeric records in one tall band", () => {
    const { gray, stride, down } = paper()
    down(130)
    const extra = [
      entry("North", 15, 14),
      entry("bay", 15, 25),
      entry("1,5", 80, 25),
      entry("0", 150, 25),
      entry("South", 15, 48),
      entry("0,5", 80, 48),
      entry("3", 150, 48),
    ]
    const table = ruledGrid(gray, stride, [...extra, ...body], 0)
    expect(table?.rows).toBe(4)
    expect(table?.cells.slice(0, 6).map((c) => c.text)).toEqual([
      "North bay",
      "1,5",
      "0",
      "South",
      "0,5",
      "3",
    ])
  })
  it("leaves unruled pages, broken borders and uncertain scans to the model", () => {
    const { gray, stride, across, down } = paper()
    across(40, 70)
    down(130, 40)
    const lines = [...headings, ...body]
    expect(ruledGrid(new Uint8Array(gray.length).fill(255), stride, lines, 2)).toBeNull()
    expect(
      ruledGrid(
        gray,
        stride,
        lines.map((l) => ({ ...l, confidence: 0.9 })),
        2,
      ),
    ).toBeNull()
    gray.fill(255, 70 * stride + 80, 70 * stride + 109)
    expect(ruledGrid(gray, stride, lines, 2)).toBeNull()
  })
})

describe("continuations at a page break", () => {
  const labels: Group = {
    kind: "header",
    lines: ["Studio", "School", "Club"].map((t, i) => entry(t, 10, 10 + i * 20)),
  }
  const rates: Group = {
    kind: "form",
    lines: ["2 567", "−4,20", "6%"].map((t, i) => entry(t, 160, 10 + i * 20)),
  }
  it("reunites aligned labels with amounts before repeated margins are dropped", () => {
    const groups = refineGroups([labels, rates], 500)
    expect(refineGroups([labels, { ...rates, kind: "table" }], 500)).toEqual(groups)
    expect(groups.map((g) => g.kind)).toEqual(["table"])
    expect(groups[0].lines.map((l) => l.text)).toEqual([
      "Studio",
      "2 567",
      "School",
      "−4,20",
      "Club",
      "6%",
    ])
  })
  it("leaves genuine headers and unrelated fields alone", () => {
    const other: Group = { ...rates, lines: [...rates.lines.slice(0, 2), entry("Page 6", 160, 50)] }
    expect(refineGroups([labels, other], 500)).toEqual([labels, other])
    expect(refineGroups([labels, { ...rates, lines: rates.lines.slice(0, 2) }], 500)[0]).toBe(
      labels,
    )
    expect(refineGroups([labels, rates], 200)).toEqual([labels, rates])
  })
})

it("retains a list number only once when the same label is read from a wider crop", () => {
  const label = entry("3.", 5, 5, 8)
  const duplicate = entry("3.", 5, 5, 33)
  const repeated = entry("3.", 5, 50)
  const different = entry("4.", 5, 5)
  expect(reliableGaps([duplicate, repeated, different], [label])).toEqual([repeated, different])
})

it("rejoins detached numbering and wrapped lines only at the body indent", () => {
  const lines = [
    entry("1.", 5, 10),
    entry("The first", 40, 10),
    entry("entry.", 40, 25),
    entry("2.", 5, 40),
    entry("Another.", 40, 40),
  ]
  expect(listText(lines)).toBe("1. The first entry.\n2. Another.")
  const ordinary = [entry("A", 5, 10), entry("B", 5, 25)]
  expect(listText(ordinary)).toBe("A\nB")
})
