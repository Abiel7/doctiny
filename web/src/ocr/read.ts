import type { PageInput, RenderedPage, Settings, Stage, WorkerReply } from "./document"

export const limits = { bytes: 50 * 1024 * 1024, pages: 40, pixels: 48_000_000 }
export const accept = ".pdf,.png,.jpg,.jpeg,.webp"
export interface Progress {
  current: number
  total: number
  stage: Stage
}
export interface ReadOptions {
  file: File
  pageLimit?: number
  settings: Settings
  signal: AbortSignal
  onProgress: (progress: Progress) => void
  onPage: (page: RenderedPage) => void
}

function isSignature(data: Uint8Array, header: number[]) {
  return header.every((byte, i) => data[i] === byte)
}

export async function fileKind(file: File) {
  if (file.size > limits.bytes) throw new Error("Choose a file no larger than 50 MB.")
  if (!file.size) throw new Error("This file is empty. Choose a PDF or an image.")
  const prefix = new Uint8Array(await file.slice(0, 1024).arrayBuffer())
  if (isSignature(prefix, [137, 80, 78, 71, 13, 10, 26, 10])) return "png"
  if (isSignature(prefix, [255, 216, 255])) return "jpeg"
  const label = new TextDecoder("latin1").decode(prefix)
  if (label.startsWith("RIFF") && label.slice(8, 12) === "WEBP") return "webp"
  if (label.includes("%PDF-")) return "pdf"
  throw new Error("Unsupported file. Open a PDF, PNG, JPEG, or WebP image.")
}

async function openImage(file: File, settings: Settings) {
  return {
    count: 1,
    close: () => Promise.resolve(),
    async render(number: number): Promise<PageInput> {
      const source = await createImageBitmap(file).catch(() => {
        throw new Error("This image could not be decoded. Try saving a fresh copy.")
      })
      let bitmap = source
      const { width, height } = source
      if (width * height > limits.pixels) {
        source.close()
        throw new Error("Choose a smaller image, up to 48 megapixels.")
      }
      const ratio = Math.min(1, 2800 / Math.max(width, height))
      if (ratio < 1) {
        try {
          bitmap = await createImageBitmap(source, {
            resizeHeight: Math.max(1, Math.round(height * ratio)),
            resizeWidth: Math.max(1, Math.round(width * ratio)),
            resizeQuality: "high",
          })
        } finally {
          source.close()
        }
      }
      return { number, bitmap, layer: [], figures: [], autoRotate: settings.autoRotate }
    },
  }
}

function parsePage(
  worker: Worker,
  input: PageInput,
  signal: AbortSignal,
  update: (stage: Stage) => void,
) {
  return new Promise<RenderedPage>((resolve, reject) => {
    const cancel = () => reject(signal.reason)
    signal.addEventListener("abort", cancel, { once: true })
    const remove = () => signal.removeEventListener("abort", cancel)
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const data = event.data
      if (data.kind === "progress") return update(data.stage)
      remove()
      if (data.kind === "error") reject(new Error(data.message))
      else resolve(data.data)
    }
    worker.onerror = () => {
      remove()
      reject(new Error("The OCR worker stopped. Check browser support and try again."))
    }
    worker.postMessage(input, [input.bitmap])
  })
}

export async function readDocument({
  file,
  settings,
  signal,
  onProgress,
  onPage,
  pageLimit = limits.pages,
}: ReadOptions) {
  const kind = await fileKind(file)
  signal.throwIfAborted()
  if (
    !(
      "OffscreenCanvas" in globalThis &&
      "Worker" in globalThis &&
      "createImageBitmap" in globalThis
    )
  ) {
    throw new Error("Use a current browser with OffscreenCanvas, or try the Python CLI.")
  }
  const source =
    kind === "pdf"
      ? await (await import("./pdf")).openPdf(file, settings, signal)
      : await openImage(file, settings)
  let worker: Worker | undefined
  try {
    if (source.count > pageLimit)
      throw new Error(
        `This PDF has ${source.count} pages. Split it into files of up to ${pageLimit} pages, or use the CLI.`,
      )
    worker = new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" })
    for (let current = 1; current <= source.count; current++) {
      signal.throwIfAborted()
      const update = (stage: Stage) => onProgress({ current, total: source.count, stage })
      update("rendering")
      const input = await source.render(current)
      if (signal.aborted) input.bitmap.close()
      signal.throwIfAborted()
      const result = await parsePage(worker, input, signal, update)
      signal.throwIfAborted()
      onPage(result)
    }
  } finally {
    worker?.terminate()
    await source.close()
  }
}
