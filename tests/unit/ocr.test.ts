import { describe, expect, it } from "vitest"
import { vocab } from "../../src/doctiny/weights/meta.json"
import { decodeLines, missingLines } from "../../web/src/ocr/detect"
import type { Line, Word } from "../../web/src/ocr/document"
import { joinLines } from "../../web/src/ocr/layout"
import { combineRuns, figureBounds } from "../../web/src/ocr/pdf-layer"
import { fileKind, limits } from "../../web/src/ocr/read"
import { decodeText } from "../../web/src/ocr/recognize"
import { betweenGroups, clusters, readingOrder } from "../../web/src/ocr/relations"
import { wordId } from "../../web/src/ocr/table-features"
import { decodeTable, regularGrid, resolveGrid } from "../../web/src/ocr/tables"

function makeLine(text: string, x: number, y: number): Line {
  return { text, box: [x, y, x + 40, y + 10], words: [], confidence: null }
}

describe("local input", () => {
  it.each([
    ["pdf", [37, 80, 68, 70, 45, 49, 46, 52]],
    ["png", [137, 80, 78, 71, 13, 10, 26, 10]],
    ["jpeg", [255, 216, 255, 0]],
    ["webp", [82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]],
  ] as const)("recognizes a %s by content", async (type, bytes) => {
    expect(await fileKind(new File([new Uint8Array(bytes)], "misleading.txt"))).toBe(type)
  })
  it("rejects unsupported, empty, and oversized inputs before reading", async () => {
    await expect(fileKind(new File(["text"], "bad.pdf"))).rejects.toThrow("Unsupported")
    await expect(fileKind(new File([], "empty.png"))).rejects.toThrow("empty")
    const file = new File(["%PDF-"], "large.pdf")
    Object.defineProperty(file, "size", { value: limits.bytes + 1 })
    await expect(fileKind(file)).rejects.toThrow("50 MB")
  })
  it("joins nearby runs but keeps two table columns separate", () => {
    const lines = combineRuns(
      [0, 42, 140].map((x, i) => ({ ...makeLine(["Lake", "survey", "42"][i], x, 0), rtl: false })),
    )
    expect(lines.map((line) => line.text)).toEqual(["Lake survey", "42"])
    expect(lines[0].words).toHaveLength(2)
    expect(
      missingLines(
        [
          [0, 0, 82, 10],
          [0, 50, 100, 62],
        ],
        lines,
      ),
    ).toEqual([[0, 50, 100, 62]])
  })
  it("reads right-to-left runs in document order", () => {
    const runs = [
      { ...makeLine("ب", 0, 0), rtl: true },
      { ...makeLine("أ", 43, 0), rtl: true },
    ]
    expect(combineRuns(runs)[0].text).toBe("أ ب")
  })
  it("excludes background scans and malformed figure coordinates", () => {
    const coordinates = new Float32Array([0, 0, 1, 0, 0, 1, 0.25, 0.25, 0.5, 0.25, 0.25, 0.75])
    expect(figureBounds(coordinates, 100, 200)).toEqual([[25, 50, 50, 150]])
    expect(figureBounds(new Float32Array([NaN, 0, 0, 0, 1, 1]), 1, 1)).toEqual([])
  })
})

describe("Indra Tiny postprocessing", () => {
  it("separates disconnected text cores at stride two", () => {
    const map = new Float32Array([0, 1, 1, 0, 1, 1, 0, ...Array(14).fill(1)])
    const boxes = decodeLines(map, 7, 1)
    expect(boxes).toHaveLength(2)
    expect(boxes[0][0]).toBeCloseTo(1.7)
    expect(boxes[1][2]).toBeCloseTo(12.3)
  })
  it("collapses repeated tokens while retaining doubles separated by blanks", () => {
    const chars: string[] = JSON.parse(vocab).chars
    const id = (s: string) => chars.indexOf(s) + 1
    const raw = [id("a"), id("a"), 0, id("a"), id(" "), id("b")]
    const steps = raw.length
    const logits = new Float32Array(steps * (chars.length + 1))
    raw.forEach((token, i) => {
      logits[i * (chars.length + 1) + token] = 24
    })
    const line = decodeText({
      ids: BigInt64Array.from(raw, BigInt),
      logits,
      length: steps,
      columns: 60,
      crop: { box: [0, 0, 60, 12], region: [0, 0, 60, 12], columns: 60 },
    })
    expect(line.text).toBe("aa b")
    expect(line.words.map((w) => w.text)).toEqual(["aa", "b"])
    expect(line.confidence).toBeCloseTo(1)
    expect(line.words[0].box[2]).toBeLessThan(line.words[1].box[0])
  })
  it("clusters using average linkage and recovers a consistent order", () => {
    const same = new Float32Array([0, 3, 1, 3, 0, -4, 1, -4, 0])
    const groups = clusters(same, 3)
    expect(groups).toEqual([[0, 1], [2]])
    const order = betweenGroups(new Float32Array([0, 0, -1, 0, 0, -1, 1, 1, 0]), 3, groups)
    expect(readingOrder(order, 2)).toEqual([1, 0])
    expect(joinLines(["inter-", "national", "waters"])).toBe("international waters")
  })
  it("preserves overlapping spans and fills only genuinely missing cells", () => {
    const cells = resolveGrid(
      [
        { row: 0, column: 0, rowSpan: 2, columnSpan: 1, text: "Site" },
        { row: 0, column: 1, rowSpan: 1, columnSpan: 2, text: "Price" },
        { row: 0, column: 2, rowSpan: 1, columnSpan: 1, text: "(kr)" },
        { row: 1, column: 2, rowSpan: 1, columnSpan: 1, text: "2026" },
      ],
      2,
      3,
      1,
    )
    expect(cells.map((c) => c.text)).toEqual(["Site", "Price (kr)", "", "2026"])
    expect(cells[2]).toMatchObject({ row: 1, column: 1 })
    expect(cells[1].columnSpan).toBe(2)
  })
  it("reconstructs a table from row, column and header predictions", () => {
    const cells: Word[] = [
      makeLine("A", 0, 0),
      makeLine("B", 50, 0),
      makeLine("a", 0, 20),
      makeLine("b", 50, 20),
    ]
    const pair = new Float32Array(48).fill(-1)
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        if (Math.floor(i / 2) === Math.floor(j / 2)) pair[16 + 4 * i + j] = 3
        if (i % 2 === j % 2) pair[32 + 4 * i + j] = 3
      }
    const table = decodeTable(cells, pair, new Float32Array([1, 0, 1, 0, -1, 0, -1, 0]))
    expect(table).toMatchObject({ rows: 2, columns: 2, headerRows: 1 })
    expect(table?.cells.map((cell) => cell.text)).toEqual(["A", "B", "a", "b"])
    expect(regularGrid([makeLine("only", 0, 0)])).toBeNull()
    expect(wordId("A216")).toEqual(wordId("a099"))
    expect(wordId("東京")).toBe(0)
  })
})
