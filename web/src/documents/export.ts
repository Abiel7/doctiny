import type { Box, Page, RenderedPage } from "../ocr/document"
import { documentText, extensions, type Format } from "./output"

export function baseName(name: string) {
  return (
    name
      .replace(/\.[^.]+$/, "")
      .replace(/[\\/:*?"<>|]/g, "-")
      .slice(0, 120)
      .trim() || "document"
  )
}

async function crop(image: ImageBitmap, [l, t, r, b]: Box) {
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(r - l)), Math.max(1, Math.round(b - t)))
  const context = canvas.getContext("2d")
  if (!context) throw new Error("Could not prepare a figure.")
  context.drawImage(image, l, t, r - l, b - t, 0, 0, canvas.width, canvas.height)
  return new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer())
}

export function hasFigures(pages: Page[]) {
  return pages.some((page) => page.blocks.some((block) => block.kind === "figure"))
}

export async function exportDocument(
  name: string,
  pages: Page[],
  sources: RenderedPage[],
  format: Format,
) {
  const stem = baseName(name)
  const filename = `${stem}.${extensions[format]}`
  const text = documentText(pages, format)
  if (format === "markdown" && hasFigures(pages)) {
    const { zipSync, strToU8 } = await import("fflate")
    const files: Record<string, Uint8Array> = { [filename]: strToU8(text) }
    for (const [i, page] of pages.entries()) {
      const figures = page.blocks.filter((b) => b.kind === "figure")
      if (!figures.length) continue
      const image = await createImageBitmap(sources[i].preview)
      try {
        for (const figure of figures) files[`images/${figure.file}`] = await crop(image, figure.box)
      } finally {
        image.close()
      }
    }
    const bytes = zipSync(files, { level: 0 })
    return new File([new Uint8Array(bytes)], `${stem}.zip`, { type: "application/zip" })
  }
  const mime = { json: "application/json", markdown: "text/markdown", text: "text/plain" }
  return new File([text], filename, { type: `${mime[format]};charset=utf-8` })
}

export function saveFile(file: File) {
  const url = URL.createObjectURL(file)
  const link = document.createElement("a")
  link.href = url
  link.download = file.name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
}
