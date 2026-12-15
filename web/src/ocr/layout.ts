import { Tensor } from "onnxruntime-web/wasm"
import { type Block, type Box, type Label, type Line, labels } from "./document"
import { centerX, centerY, groupRows, height, median, union, width } from "./geometry"
import { drawInk, type Surface } from "./raster"
import { betweenGroups, clusters, readingOrder } from "./relations"
import { float, floats, load } from "./runtime"

export interface Group {
  kind: Label
  lines: Line[]
}

function features(line: Line, page: Surface, medianHeight: number) {
  const { box, text } = line
  const [x0, y0, x1, y1] = box
  const w = width(box),
    h = height(box)
  const chars = Array.from(text)
  const length = chars.reduce((n, c) => n + (/[\u3000-\u9fff\uff00-\uffef]/u.test(c) ? 2 : 1), 0)
  return [
    x0 / page.width,
    y0 / page.height,
    x1 / page.width,
    y1 / page.height,
    centerX(box) / page.width,
    centerY(box) / page.height,
    w / page.width,
    Math.log(h / medianHeight),
    Math.log(w / h) / 4,
    (20 * medianHeight) / page.height,
    Math.log1p(length) / 5,
    chars.filter((c) => /\p{N}/u.test(c)).length / Math.max(1, chars.length),
    Number(/^([•–▪◦*·→-]|\d{1,3}[.)])/.test(text)),
    Number(text.endsWith("-")),
    Number(/[.!?:;。！？：；．]$/u.test(text)),
    Number(/^\p{Lu}/u.test(text)),
  ]
}

function thumbnails(page: Surface, lines: Line[]) {
  const data = new Float32Array(lines.length * 12 * 48)
  lines.forEach(({ box }, i) => {
    const h = height(box)
    const crop: Box = [
      Math.floor(box[0]),
      Math.max(0, Math.floor(box[1] - 0.25 * h)),
      Math.floor(box[2]),
      Math.min(page.height, Math.floor(box[3] + 0.25 * h)),
    ]
    const w = Math.max(1, Math.min(48, Math.round((12 * width(crop)) / height(crop))))
    if (width(crop) >= 1 && height(crop) >= 2) drawInk(page, crop, w, 12, 48, data, i * 12 * 48)
  })
  return float(data, 1, lines.length, 1, 12, 48)
}

export async function layout(page: Surface, lines: Line[]): Promise<Group[]> {
  const n = lines.length
  if (n < 2) return n ? [{ kind: "paragraph", lines }] : []
  const model = await load("order")
  const mh = median(lines.map((line) => height(line.box)))
  const result = await model.run({
    feats: float(Float32Array.from(lines.flatMap((line) => features(line, page, mh))), 1, n, 16),
    thumbs: thumbnails(page, lines),
    mask: new Tensor("bool", new Uint8Array(n).fill(1), [1, n]),
    has_img: float(new Float32Array(n).fill(1), 1, n),
  })
  const classes = floats(result.cls)
  const groups = clusters(floats(result.same), n)
  const order = readingOrder(betweenGroups(floats(result.a), n, groups), groups.length)
  return order.map((index) => {
    const ids = groups[index]
    const totals = labels.map((_, k) =>
      ids.reduce((sum, i) => sum + classes[i * labels.length + k], 0),
    )
    const kind = labels[totals.indexOf(Math.max(...totals))]
    return { kind, lines: groupRows(ids.map((i) => lines[i])).flat() }
  })
}

export function joinLines(lines: string[]) {
  return lines.reduce((previous, next) => {
    if (!previous) return next
    if (/\p{L}-$/u.test(previous) && /^\p{Ll}/u.test(next)) return previous.slice(0, -1) + next
    if (/[\u3000-\u9fff]$/u.test(previous) && /^[\u3000-\u9fff]/u.test(next)) return previous + next
    return `${previous} ${next}`
  }, "")
}

// PDF producers often place the item number in a separate text object.
// Only fold wrapped lines when they align with the body of a numbered item.
export function listText(lines: Line[]) {
  const original = () => lines.map((l) => l.text).join("\n")
  const items: string[][] = []
  let indent = 0
  for (const row of groupRows(lines)) {
    const [first, ...rest] = row
    if (/^\d{1,3}[.)]$/.test(first.text) && rest.length) {
      indent = rest[0].box[0]
      items.push([row.map((l) => l.text).join(" ")])
    } else if (items.length && Math.abs(first.box[0] - indent) < height(first.box)) {
      items[items.length - 1].push(row.map((l) => l.text).join(" "))
    } else return original()
  }
  return items.map(joinLines).join("\n")
}

export function blocksFromGroups(groups: Group[]): Block[] {
  const headings = groups.filter((g) => g.kind === "heading")
  const tallest = Math.max(...headings.map((g) => height(g.lines[0].box)))
  return groups.map(({ lines, kind }): Block => {
    const box = union(lines.map((l) => l.box))
    const texts = lines.map((line) => line.text)
    const text =
      kind === "list"
        ? listText(lines)
        : kind === "form" || kind === "contents" || kind === "table"
          ? texts.join("\n")
          : joinLines(texts)
    const base = { box, text, lines }
    if (kind === "heading")
      return { ...base, kind, level: height(lines[0].box) >= tallest * 0.9 ? 1 : 2 }
    if (kind === "table") return { ...base, kind: "form" }
    return { ...base, kind }
  })
}

export function insertFigures(blocks: Block[], figures: Box[], number: number) {
  for (const [idx, box] of figures.entries()) {
    const before = blocks.findIndex((block) => centerY(block.box) > centerY(box))
    blocks.splice(before < 0 ? blocks.length : before, 0, {
      kind: "figure",
      box,
      lines: [],
      file: `page-${number}-figure-${idx + 1}.png`,
      text: `Figure ${idx + 1}`,
    })
  }
}
