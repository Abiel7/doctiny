// Input contract for Indra Tiny v1's separator and relation models. Adapted from
// Datalab's indra_ocr/table_rel.py under Apache-2.0. See NOTICE for provenance.
import type { Box, Line, Word } from "./document"
import { clamp, height, median, union, width } from "./geometry"
import { inputTensor, type Surface } from "./raster"
import { float, floats, integers, load } from "./runtime"

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let v = i
  for (let bit = 0; bit < 8; bit++) v = (v >>> 1) ^ (v & 1 ? 0xedb88320 : 0)
  return v
})

export function wordId(text: string) {
  const token = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\p{Nd}/gu, "0")
  if (Array.from(token).some((c) => /\p{L}/u.test(c) && !/\p{Script=Latin}/u.test(c))) return 0
  let crc = 0xffffffff
  for (const byte of new TextEncoder().encode(token))
    crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255]
  return (((crc ^ 0xffffffff) >>> 0) % 4095) + 1
}

async function separators(page: Surface, box: Box, mh: number) {
  const pad = 1.5 * mh
  const bounds: Box = [
    Math.max(0, Math.floor(box[0] - pad)),
    Math.max(0, Math.floor(box[1] - pad)),
    Math.min(page.width, Math.ceil(box[2] + pad)),
    Math.min(page.height, Math.ceil(box[3] + pad)),
  ]
  const scale = Math.min(12 / mh, 1024 / Math.max(width(bounds), height(bounds)))
  if (Math.min(width(bounds), height(bounds)) * scale < 16)
    return () => new Array<number>(8).fill(0)
  const model = await load("split")
  const { logits } = await model.run({ x: inputTensor(page, scale, bounds) })
  const w = logits.dims[3],
    h = logits.dims[2]
  const probs = floats(logits).map((v) => 1 / (1 + Math.exp(-v)))
  function band(channel: number, a: number, b: number, lo: number, hi: number) {
    const vertical = channel === 1
    const limit = vertical ? h : w
    const start = clamp(Math.floor(lo), 0, limit)
    const end = clamp(Math.ceil(hi), start, limit)
    let best = 0
    for (let i = 0; i < 8; i++) {
      const row = Math.floor(a + ((b - a) * (i + 0.5)) / 8)
      if (row < 0 || row >= (vertical ? w : h)) continue
      let sum = 0
      for (let col = start; col < end; col++) {
        sum += probs[channel * w * h + (vertical ? col * w + row : row * w + col)]
      }
      best = Math.max(best, sum / Math.max(end - start, 1))
    }
    return best
  }
  return (box: Box) => {
    const [x, y, r, b] = box.map((value, i) => ((value - bounds[i % 2]) * scale) / 2)
    const d = Math.max(b - y, 1)
    return [
      band(0, b - 0.1 * d, b + 0.8 * d, x, r),
      band(0, y - 0.8 * d, y + 0.1 * d, x, r),
      band(1, x - 2 * d, x + 0.1 * d, y, b),
      band(1, r - 0.1 * d, r + 2 * d, y, b),
      band(0, y + 0.3 * d, b - 0.3 * d, x, r),
      band(1, x + 0.2 * d, r - 0.2 * d, y, b),
      band(2, y, b, x, r),
      1,
    ]
  }
}

function borderFeatures(
  gray: Uint8Array,
  stride: number,
  box: Box,
  tableWidth: number,
  text: string,
) {
  const [x, y, r, b] = box
  const d = height(box)
  const rows = gray.length / stride
  function ink(l: number, t: number, right: number, bottom: number) {
    const x0 = Math.max(0, Math.floor(l)),
      x1 = Math.min(stride, Math.ceil(right))
    const y0 = Math.max(0, Math.floor(t)),
      y1 = Math.min(rows, Math.ceil(bottom))
    let count = 0
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) if (gray[yy * stride + xx] < 128) count++
    }
    return count / Math.max((x1 - x0) * (y1 - y0), 1)
  }
  function rule(top: number, bottom: number) {
    let best = 0.7,
      index = -1
    for (let j = Math.max(0, Math.floor(top)); j < Math.min(rows, Math.ceil(bottom)); j++) {
      const density = ink(x, j, r, j + 1)
      if (density >= best) {
        best = density
        index = j
      }
    }
    const dark = (column: number) => {
      const p = stride * index + column
      return gray[p] < 128 || gray[p - stride] < 128 || gray[p + stride] < 128
    }
    const mid = Math.floor((x + r) / 2)
    if (index < 0 || !dark(mid)) return [0, 0, 0]
    let left = mid,
      right = mid + 1
    while (left > 0 && dark(left - 1)) left--
    while (right < stride && dark(right)) right++
    return [1, Math.min((x - left) / tableWidth, 1), Math.min((right - r) / tableWidth, 1)]
  }
  return [
    ink(x, y - 0.45 * d, r, y - 0.1 * d),
    ink(x, b + 0.1 * d, r, b + 0.45 * d),
    ink(x - 0.5 * d, y, x - 0.1 * d, b),
    ink(r + 0.1 * d, y, r + 0.5 * d, b),
    Number(/[\u2e80-\uffff]/u.test(text)),
    ...rule(b + 0.05 * d, b + 0.8 * d),
    ...rule(y - 0.8 * d, y - 0.05 * d),
    1,
  ]
}

function wordFeatures(words: Word[], i: number, bounds: Box, mh: number) {
  const { box, text } = words[i]
  const span = width(bounds),
    h = height(bounds),
    d = height(box)
  const [l, t, r, b] = box.map((v, k) => v - bounds[k % 2])
  const chars = Array.from(text)
  const fractions = [/\p{Nd}/u, /\p{L}/u, /\p{Lu}/u, /\p{P}/u, /\p{S}/u].map(
    (pattern) => chars.filter((c) => pattern.test(c)).length / chars.length,
  )
  return [
    l / span,
    t / h,
    r / span,
    b / h,
    l / mh / 50,
    t / mh / 50,
    width(box) / mh / 20,
    d / mh,
    Math.log1p(chars.length) / 4,
    ...fractions,
    Number(/^\p{N}/u.test(text)),
    Number(text.endsWith(":")),
    i / Math.max(words.length - 1, 1),
    Number(i === 0),
    Number(i === words.length - 1),
    i ? Math.min(1, (box[0] - words[i - 1].box[2]) / (10 * d)) : 1,
    i + 1 < words.length ? Math.min(1, (words[i + 1].box[0] - box[2]) / (10 * d)) : 1,
  ]
}

export async function tableInput(page: Surface, gray: Uint8Array, lines: Line[]) {
  const words = lines.flatMap((l) => l.words)
  const bounds = union(words.map((w) => w.box))
  const mh = Math.max(1, median(words.map((w) => height(w.box))))
  const features = new Float32Array(words.length * 41)
  const norm = new Float32Array(words.length * 4)
  const split = await separators(page, bounds, mh)
  let index = 0
  for (const line of lines) {
    line.words.forEach(({ box, text }, i) => {
      norm.set(
        box.map((v, k) => (v - bounds[k % 2]) / mh),
        index * 4,
      )
      const borders = borderFeatures(gray, page.width, box, width(bounds), text)
      features.set(
        [...wordFeatures(line.words, i, bounds, mh), ...borders, ...split(box)],
        index * 41,
      )
      index++
    })
  }
  return {
    feat: float(features, 1, words.length, 41),
    box: float(norm, 1, words.length, 4),
    wid: integers(
      words.map((w) => wordId(w.text)),
      1,
      words.length,
    ),
  }
}
