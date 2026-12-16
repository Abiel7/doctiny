import { detect, missingLines } from "./detect"
import type { PageInput, RenderedPage, Stage, WorkerReply } from "./document"
import { height, width } from "./geometry"
import { blocksFromGroups, insertFigures, layout } from "./layout"
import { pixels, surface, upright } from "./raster"
import { separateRateColumns } from "./rate-columns"
import { recognize } from "./recognize"
import { refineGroups, reliableGaps } from "./refine"
import { load } from "./runtime"
import { reconstruct } from "./tables"

const reply = (message: WorkerReply) => self.postMessage(message)
const progress = (stage: Stage) => reply({ kind: "progress", stage })

async function parse({
  bitmap,
  layer,
  figures,
  number,
  autoRotate,
}: PageInput): Promise<RenderedPage> {
  const start = performance.now()
  const raster = surface(bitmap.width, bitmap.height)
  raster.drawImage(bitmap, 0, 0)
  bitmap.close()
  progress("loading")
  await Promise.all([load("det"), load("order")])
  const { canvas, rotation } =
    autoRotate && !layer.length
      ? await upright(raster.canvas)
      : { canvas: raster.canvas, rotation: 0 }
  const preview = canvas.convertToBlob({ type: "image/jpeg", quality: 0.94 })
  progress("detecting")
  const gray = pixels(canvas)
  const candidates = missingLines(await detect(canvas), layer)
  // The order model allocates an N x N matrix. Reject pathological inputs before inference.
  if (layer.length + candidates.length > 768) {
    throw new Error(`Page ${number} has too many lines for this browser. Try the Python CLI.`)
  }
  progress("reading")
  const detected = candidates.length
    ? reliableGaps(await recognize(canvas, gray, candidates), layer)
    : []
  const lines = [...layer, ...detected].sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0])
  progress("layout")
  const groups = refineGroups(await layout(canvas, lines), canvas.height)
  const blocks = blocksFromGroups(groups)
  for (const [i, group] of groups.entries()) {
    if (group.kind !== "table") continue
    progress("tables")
    const grid = await reconstruct(canvas, gray, group.lines)
    if (!grid) continue
    const table = separateRateColumns(grid)
    blocks[i] = {
      ...blocks[i],
      kind: "table",
      table,
      text: [table.preface, ...table.cells.map((cell) => cell.text)].filter(Boolean).join(" "),
    }
  }
  if (!rotation) {
    insertFigures(
      blocks,
      figures.filter((b) => width(b) * height(b) > canvas.width * canvas.height * 0.01),
      number,
    )
  }
  return {
    page: {
      number,
      width: canvas.width,
      height: canvas.height,
      rotation,
      blocks,
      source: layer.length ? (detected.length ? "mixed" : "pdf") : "ocr",
      elapsedMs: Math.round(performance.now() - start),
    },
    preview: await preview,
  }
}

self.onmessage = async (event: MessageEvent<PageInput>) => {
  try {
    reply({ kind: "page", data: await parse(event.data) })
  } catch (error) {
    reply({
      kind: "error",
      message: error instanceof Error ? error.message : "Indra Tiny could not read the page.",
    })
  }
}
