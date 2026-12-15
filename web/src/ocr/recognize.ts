import { z } from "zod"
import { rec_height, rec_window, vocab } from "../../../src/doctiny/weights/meta.json"
import type { Box, Line, Word } from "./document"
import { align, clamp, height, width } from "./geometry"
import { darkLine, drawInk, type Surface } from "./raster"
import { float, floats, integers, load } from "./runtime"

const alphabet = z
  .object({ blank: z.literal(0), chars: z.array(z.string()) })
  .parse(JSON.parse(vocab)).chars
const bandHeight = rec_height * rec_window
const padY = (rec_window * 1.4 - 1) / 2
const maxBatchColumns = 8192

function crop(box: Box) {
  const h = height(box)
  const region: Box = [
    Math.floor(box[0] - 0.3 * h),
    Math.floor(box[1] - padY * h),
    Math.ceil(box[2] + 0.3 * h),
    Math.ceil(box[3] + padY * h),
  ]
  return {
    box,
    region,
    columns: clamp(Math.round((width(region) * bandHeight) / height(region)), 8, 4096),
  }
}

type Crop = ReturnType<typeof crop>
function batches(boxes: Box[]) {
  const groups: Crop[][] = []
  for (const c of boxes.map(crop).sort((a, b) => a.columns - b.columns)) {
    const group = groups.at(-1)
    if (
      group &&
      group.length < 32 &&
      c.columns <= 1.4 * Math.max(64, group[0].columns) &&
      (group.length + 1) * c.columns <= maxBatchColumns
    )
      group.push(c)
    else groups.push([c])
  }
  return groups
}

interface Tokens {
  ids: BigInt64Array
  logits: Float32Array
  columns: number
  length: number
  crop: Crop
}

// CTC repeats consecutive characters. A blank separates two identical letters.
// Compute the chosen token's softmax probability only on the frames we keep.
export function decodeText({
  ids,
  logits,
  columns,
  length,
  crop: { box, region, columns: valid },
}: Tokens): Line {
  const classes = alphabet.length + 1
  const xscale = (width(region) * columns) / (ids.length * valid)
  const pad = height(box) * 0.35
  let total = 0,
    count = 0,
    text = ""
  const words: Word[] = []
  let current: Word | undefined
  for (let i = 0; i < length; i++) {
    if (ids[i] === 0n || ids[i] === ids[i - 1]) continue
    const id = Number(ids[i]),
      char = alphabet[id - 1]
    const peak = logits[classes * i + id]
    let sum = 0
    for (let j = 0; j < classes; j++) sum += Math.exp(logits[classes * i + j] - peak)
    total += 1 / sum
    count++
    text += char
    if (!char.trim()) {
      current = undefined
      continue
    }
    const x = clamp(region[0] + (i + 0.5) * xscale, box[0], box[2])
    if (!current) {
      current = { text: "", box: [Math.max(box[0], x - pad), box[1], x, box[3]] }
      words.push(current)
    }
    current.text += char
    current.box[2] = Math.min(box[2], x + pad)
  }
  return { box, text: text.trim(), confidence: count ? total / count : 0, words }
}

export async function recognize(page: Surface, gray: Uint8Array, boxes: Box[]) {
  const model = await load("rec")
  const lines: Line[] = []
  for (const group of batches(boxes)) {
    const columns = align(Math.max(32, group[group.length - 1].columns), 8)
    const input = new Float32Array(group.length * bandHeight * columns)
    group.forEach(({ box, region, columns: w }, i) => {
      drawInk(
        page,
        region,
        w,
        bandHeight,
        columns,
        input,
        i * bandHeight * columns,
        darkLine(gray, page.width, box),
      )
    })
    const result = await model.run({
      x: float(input, group.length, 1, bandHeight, columns),
      widths: integers(
        group.map((c) => c.columns),
        group.length,
      ),
    })
    const ids = result.ids.data,
      lengths = result.lengths.data
    const logits = floats(result.logits)
    if (!(ids instanceof BigInt64Array && lengths instanceof BigInt64Array)) {
      throw new Error("Unsupported recognizer output.")
    }
    const steps = result.ids.dims[1],
      stride = steps * (alphabet.length + 1)
    group.forEach((c, i) => {
      const line = decodeText({
        ids: ids.subarray(i * steps, (i + 1) * steps),
        logits: logits.subarray(i * stride, (i + 1) * stride),
        columns,
        length: Number(lengths[i]),
        crop: c,
      })
      if (line.text && line.confidence !== null && line.confidence >= 0.5) lines.push(line)
    })
  }
  return lines.sort((a, b) => a.box[1] - b.box[1])
}
