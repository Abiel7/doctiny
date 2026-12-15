import { filtered, pageText } from "../documents/output"
import { defaults } from "../ocr/document"
import { readDocument } from "../ocr/read"
import type { NanoMessage } from "./nano.worker"

export const maxPages = 6
export const engines = {
  indra: "Indra Tiny v1 · DocTiny",
  nano: "OCRia-nano-1.5 (v1.5.1) · LiteParse 2.24.0",
} as const
export type Engine = keyof typeof engines
export interface Comparison {
  engines: typeof engines
  sha256: string
  indra: string[]
  nano: string[]
}
export interface Evaluated {
  result: Comparison
  previews: Blob[]
}
type Update = (message: string) => void

async function nano(file: File, signal: AbortSignal, update: Update, pageCount: number) {
  const worker = new Worker(new URL("./nano.worker.ts", import.meta.url), { type: "module" })
  update("Loading OCRia-nano and verifying weights")
  try {
    return await new Promise<string[]>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true })
      worker.onerror = () =>
        reject(
          new Error("The LiteParse worker stopped. Try a smaller document or a current browser."),
        )
      worker.onmessage = (event: MessageEvent<NanoMessage>) => {
        const msg = event.data
        if (signal.aborted) return
        switch (msg.type) {
          case "ready":
            update(`OCRia-nano · Reading ${pageCount} ${pageCount === 1 ? "page" : "pages"}`)
            file
              .arrayBuffer()
              .then((bytes) => {
                signal.throwIfAborted()
                worker.postMessage(bytes, [bytes])
              })
              .catch(reject)
            break
          case "page":
            if (msg.number > 0) update(`OCRia-nano · Page ${msg.number} of ${pageCount}`)
            break
          case "result":
            if (msg.pages.length !== pageCount)
              reject(new Error("The readers returned different page counts."))
            else resolve(msg.pages)
            break
          case "error":
            reject(new Error(msg.message))
        }
      }
    })
  } finally {
    worker.terminate()
  }
}

async function checksum(file: File) {
  if (!globalThis.crypto?.subtle)
    throw new Error("Open DocTiny on localhost or HTTPS to verify the input.")
  const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer())
  return Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, "0")).join("")
}

export async function compare(file: File, signal: AbortSignal, update: Update): Promise<Evaluated> {
  signal.throwIfAborted()
  const indra: string[] = []
  const previews: Blob[] = []
  const settings = { ...defaults, includeFigures: false }
  update("Opening document")
  await readDocument({
    file,
    signal,
    settings,
    pageLimit: maxPages,
    onProgress: ({ current, total }) => update(`Indra Tiny · Page ${current} of ${total}`),
    onPage: ({ page, preview }) => {
      indra.push(pageText(filtered(page, settings), "markdown"))
      previews.push(preview)
    },
  })
  const sha256 = await checksum(file)
  signal.throwIfAborted()
  const other = await nano(file, signal, update, indra.length)
  signal.throwIfAborted()
  return { result: { engines, sha256, indra, nano: other }, previews }
}
