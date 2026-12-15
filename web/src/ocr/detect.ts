import { det_long_side as detSide } from "../../../src/doctiny/weights/meta.json"
import type { Box, Line } from "./document"
import { clamp, height, intersection, median, width } from "./geometry"
import { inputTensor, type Surface } from "./raster"
import { floats, load } from "./runtime"

// A connected component in the core map is one line. The other channels predict
// the distance from each core pixel to both edges of the ink at stride two.
export function decodeLines(map: Float32Array, w: number, h: number): Box[] {
  const size = w * h
  const queue = new Uint32Array(size)
  const visited = new Uint8Array(size)
  const result: Box[] = []
  let end = 0
  function visit(i: number) {
    if (!visited[i] && map[i] > 0) {
      queue[end++] = i
      visited[i] = 1
    }
  }
  for (let origin = 0; origin < size; origin++) {
    if (visited[origin] || map[origin] <= 0) continue
    let left = w,
      right = 0,
      top = 0,
      bottom = 0
    end = 0
    visit(origin)
    for (let start = 0; start < end; start++) {
      const i = queue[start],
        x = i % w,
        y = Math.floor(i / w)
      left = Math.min(left, x)
      right = Math.max(right, x + 1)
      top += y * 2 + 1 - map[size + i]
      bottom += y * 2 + 1 + map[2 * size + i]
      if (x > 0) visit(i - 1)
      if (x + 1 < w) visit(i + 1)
      if (y > 0) visit(i - w)
      if (y + 1 < h) visit(i + w)
    }
    if (end < 2) continue
    const grow = (0.15 * (bottom - top)) / end
    if (grow > 0) result.push([2 * left - grow, top / end, 2 * right + grow, bottom / end])
  }
  return result
}

export async function detect(page: Surface) {
  const det = await load("det")
  async function run(side: number) {
    const scale = side / Math.max(page.width, page.height)
    const { out } = await det.run({ x: inputTensor(page, scale) })
    return { boxes: decodeLines(floats(out), out.dims[3], out.dims[2]), scale }
  }
  let detection = await run(detSide)
  if (detection.boxes.length >= 8) {
    const h = median(detection.boxes.map(height))
    if (h < 9)
      detection = await run(Math.floor(Math.min(2048, (detSide * 12) / Math.max(h, 1)) / 32) * 32)
  }
  const { scale, boxes } = detection
  return boxes
    .map(
      ([l, t, r, b]): Box => [
        clamp(l / scale, 0, page.width),
        clamp(t / scale, 0, page.height),
        clamp(r / scale, 0, page.width),
        clamp(b / scale, 0, page.height),
      ],
    )
    .filter((box) => width(box) > 1 && height(box) > 1)
}

export function missingLines(boxes: Box[], layer: Line[]) {
  if (!layer.length) return boxes
  return boxes.filter((box) => {
    const area = width(box) * height(box)
    let covered = 0
    for (const line of layer) {
      covered += intersection(box, line.box)
      if (covered >= area * 0.4) return false
    }
    return true
  })
}
