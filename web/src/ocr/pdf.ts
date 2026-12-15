import {
  GlobalWorkerOptions,
  getDocument,
  type PageViewport,
  type PDFPageProxy,
  Util,
} from "pdfjs-dist"
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url"
import type { Box, PageInput, Settings } from "./document"
import { clamp, height, width } from "./geometry"
import { combineRuns, figureBounds, type Run } from "./pdf-layer"

GlobalWorkerOptions.workerSrc = workerUrl

async function textLayer(page: PDFPageProxy, view: PageViewport) {
  const content = await page.getTextContent()
  const runs: Run[] = []
  for (const item of content.items) {
    if (!("str" in item) || !item.str.trim() || item.str.includes("\ufffd")) continue
    const matrix: number[] = Util.transform(view.transform, item.transform)
    const [a, b, , , x, y] = matrix
    // Sideways text is handled in the raster pass.
    if (Math.abs(b) > Math.abs(a) * 0.2 || a <= 0) continue
    const size = Math.hypot(matrix[2], matrix[3])
    const text = item.str.trim()
    const unit = (item.width * view.scale) / item.str.length
    const start = x + (item.str.length - item.str.trimStart().length) * unit
    const box: Box = [
      clamp(start, 0, view.width),
      clamp(y - size * 0.78, 0, view.height),
      clamp(start + text.length * unit, 0, view.width),
      clamp(y + size * 0.16, 0, view.height),
    ]
    if (width(box) > 0.5 && height(box) > 0.5) runs.push({ text, box, rtl: item.dir === "rtl" })
    if (runs.length > 16000)
      throw new Error("This PDF page has too many text fragments. Try the CLI.")
  }
  return combineRuns(runs)
}

export async function openPdf(file: File, settings: Settings, signal: AbortSignal) {
  const base = new URL("pdfjs/", document.baseURI)
  const asset = (path: string) => new URL(`${path}/`, base).href
  const data = await file.arrayBuffer()
  signal.throwIfAborted()
  const task = getDocument({
    data,
    standardFontDataUrl: asset("standard_fonts"),
    cMapUrl: asset("cmaps"),
    cMapPacked: true,
    wasmUrl: asset("wasm"),
    iccUrl: asset("iccs"),
    maxImageSize: 48_000_000,
    enableXfa: false,
    disableWorkerRendering: true,
  })
  const abort = () => {
    void task.destroy()
  }
  signal.addEventListener("abort", abort, { once: true })
  const close = async () => {
    signal.removeEventListener("abort", abort)
    if (!task.destroyed) await task.destroy()
  }
  try {
    const doc = await task.promise
    return {
      count: doc.numPages,
      close,
      async render(number: number): Promise<PageInput> {
        const page = await doc.getPage(number)
        const natural = page.getViewport({ scale: 1 })
        const max = Math.max(natural.width, natural.height)
        const view = page.getViewport({ scale: Math.min(200 / 72, 2400 / max) })
        const canvas = document.createElement("canvas")
        canvas.width = Math.ceil(view.width)
        canvas.height = Math.ceil(view.height)
        try {
          const [layer] = await Promise.all([
            settings.forceOcr ? [] : textLayer(page, view),
            page.render({ canvas, viewport: view, recordImages: true }).promise,
          ])
          signal.throwIfAborted()
          return {
            number,
            layer,
            bitmap: await createImageBitmap(canvas),
            autoRotate: settings.autoRotate,
            figures: figureBounds(page.imageCoordinates, canvas.width, canvas.height),
          }
        } finally {
          canvas.width = 0
          page.cleanup()
        }
      },
    }
  } catch (error) {
    await close()
    if (error instanceof Error && error.name === "PasswordException")
      throw new Error("This PDF is password protected. Open an unlocked copy.")
    signal.throwIfAborted()
    throw new Error("Could not open this PDF. Check that it is a complete, readable file.")
  }
}
