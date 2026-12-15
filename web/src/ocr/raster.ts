import type { Box } from "./document"
import { align, clamp, height, width } from "./geometry"
import { float, floats, load } from "./runtime"

export type Surface = OffscreenCanvas
export function surface(w: number, h: number) {
  const canvas = new OffscreenCanvas(w, h)
  const context = canvas.getContext("2d", { alpha: false, willReadFrequently: true })
  if (!context) throw new Error("This browser could not open a drawing surface.")
  context.fillStyle = "#fff"
  context.fillRect(0, 0, w, h)
  return context
}
export function pixels(page: Surface) {
  const ctx = page.getContext("2d")
  if (!ctx) throw new Error("Could not read the page.")
  const rgba = ctx.getImageData(0, 0, page.width, page.height).data
  const gray = new Uint8Array(page.width * page.height)
  for (let i = 0; i < gray.length; i++) {
    gray[i] = (77 * rgba[i * 4] + 150 * rgba[i * 4 + 1] + 29 * rgba[i * 4 + 2] + 128) >> 8
  }
  return gray
}

export function drawInk(
  page: Surface,
  region: Box,
  w: number,
  h: number,
  stride: number,
  target: Float32Array,
  offset = 0,
  invert = false,
) {
  const ctx = surface(w, h)
  if (invert) {
    ctx.fillStyle = "#000"
    ctx.fillRect(0, 0, w, h)
  }
  ctx.imageSmoothingQuality = width(region) > w || height(region) > h ? "high" : "low"
  ctx.drawImage(page, region[0], region[1], width(region), height(region), 0, 0, w, h)
  const gray = pixels(ctx.canvas)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = gray[y * w + x]
      target[offset + y * stride + x] = (invert ? v : 255 - v) / 255
    }
  }
  ctx.canvas.width = 0
}

export function inputTensor(
  page: Surface,
  scale: number,
  bounds: Box = [0, 0, page.width, page.height],
  square = false,
) {
  const w = Math.max(1, Math.round(width(bounds) * scale))
  const h = Math.max(1, Math.round(height(bounds) * scale))
  const W = align(square ? Math.max(w, h) : w, 32)
  const H = align(square ? Math.max(w, h) : h, 32)
  const buffer = new Float32Array(H * W)
  drawInk(page, bounds, w, h, W, buffer)
  return float(buffer, 1, 1, H, W)
}

function rotate(page: Surface, angle: number) {
  if (!angle) return page
  const radians = (angle * Math.PI) / 180
  const c = Math.abs(Math.cos(radians)),
    s = Math.abs(Math.sin(radians))
  const ctx = surface(
    Math.round(page.width * c + page.height * s),
    Math.round(page.height * c + page.width * s),
  )
  ctx.translate(ctx.canvas.width / 2, ctx.canvas.height / 2)
  ctx.rotate(radians)
  ctx.drawImage(page, -page.width / 2, -page.height / 2)
  return ctx.canvas
}

// Estimate skew by maximizing the change in ink density between adjacent rows.
// A coarse search uses a thumbnail, then the best candidates are checked at 800px.
function rowScore(page: Surface, side: number) {
  const scale = side / Math.max(page.width, page.height)
  const w = Math.max(1, Math.round(page.width * scale)),
    h = Math.max(1, Math.round(page.height * scale))
  const sample = surface(w, h)
  sample.imageSmoothingQuality = "high"
  sample.drawImage(page, 0, 0, w, h)
  const gray = pixels(sample.canvas)
  const rows = new Float64Array(2 * side + 4)
  return (a: number) => {
    rows.fill(0)
    const sin = Math.sin((a * Math.PI) / 180),
      cos = Math.cos((a * Math.PI) / 180)
    for (let y = 0; y < h; y++) {
      let yRot = side + (y - h / 2) * cos - (w / 2) * sin
      for (let x = 0; x < w; x++, yRot += sin) {
        const ink = 255 - gray[y * w + x]
        if (ink < 16) continue
        const k = Math.floor(yRot)
        rows[k] += ink * (1 - (yRot - k))
        rows[k + 1] += ink * (yRot - k)
      }
    }
    let value = 0
    for (let i = 1; i < rows.length; i++) value += (rows[i] - rows[i - 1]) ** 2
    return value
  }
}

function deskew(page: Surface) {
  const fast = rowScore(page, 156)
  const coarse = Array.from({ length: 45 }, (_, i) => (i - 22) * 2).map((angle) => ({
    angle,
    value: fast(angle),
  }))
  coarse.sort((a, b) => b.value - a.value)
  if (!coarse[0].value) return 0
  const score = rowScore(page, 800)
  const straight = score(0)
  let best = straight
  let angle = 0
  for (const center of new Set([coarse[0].angle, coarse[1].angle, 0])) {
    for (let i = -4; i <= 4; i++) {
      const a = center + i * 0.5
      const s = score(a)
      if (s > best) {
        best = s
        angle = a
      }
    }
  }
  const center = angle
  for (let i = -4; i <= 4; i++) {
    const a = center + i * 0.1
    const s = score(a)
    if (s > best) {
      best = s
      angle = a
    }
  }
  return best > straight * 1.08 && Math.abs(angle) >= 0.3 ? Math.round(angle * 10) / 10 : 0
}

export async function upright(page: Surface) {
  const orient = await load("orient")
  const { p } = await orient.run({
    x: inputTensor(page, 768 / Math.max(page.width, page.height), undefined, true),
  })
  const probs = floats(p)
  const turn = probs.findIndex((v) => v > 0.95)
  const degrees = turn > 0 && turn < 4 ? (turn === 3 ? -90 : turn * 90) : 0
  const rotated = rotate(page, degrees)
  const tilt = deskew(rotated)
  return { canvas: rotate(rotated, tilt), rotation: Math.round((degrees + tilt) * 10) / 10 }
}

export function darkLine(gray: Uint8Array, stride: number, box: Box) {
  const histogram = new Uint32Array(256)
  let size = 0
  const left = clamp(Math.floor(box[0]), 0, stride)
  const right = clamp(Math.ceil(box[2]), 0, stride)
  const bottom = Math.min(gray.length / stride, Math.ceil(box[3]))
  for (let y = Math.max(0, Math.floor(box[1])); y < bottom; y++) {
    for (let x = left; x < right; x++) {
      histogram[gray[y * stride + x]]++
      size++
    }
  }
  function percentile(p: number) {
    let sum = 0
    for (let i = 0; i < 256; i++) {
      sum += histogram[i]
      if (sum >= size * p) return i
    }
    return 255
  }
  const mid = percentile(0.5)
  return percentile(0.98) - mid > 2 * (mid - percentile(0.02)) + 8
}
