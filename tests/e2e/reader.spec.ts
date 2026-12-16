import { readdir, readFile } from "node:fs/promises"
import { basename, extname } from "node:path"
import { gunzipSync } from "node:zlib"
import { strFromU8, unzipSync } from "fflate"
import { expect, sample, test } from "./site"

test("the production workers ship one lossless copy of each binary", async () => {
  const dir = "dist/assets"
  const assets = (await readdir(dir)).filter((name) => /\.(wasm|onnx)(\.gz)?$/.test(name))
  expect(assets).toHaveLength(8)
  async function packedSize(path: string) {
    const ext = extname(path)
    const stem = basename(path, ext)
    const matches = assets.filter((f) => f.startsWith(`${stem}-`) && f.endsWith(`${ext}.gz`))
    expect(matches, path).toHaveLength(1)
    const compressed = await readFile(`${dir}/${matches[0]}`)
    const source = await readFile(new URL(import.meta.resolve(path)))
    expect(gunzipSync(compressed).equals(source), path).toBe(true)
    return compressed.length
  }

  let reader = await packedSize("onnxruntime-web/ort-wasm-simd-threaded.wasm")
  for (const model of ["det", "orient", "rec", "order", "tsr_rel", "tsr_split"])
    reader += await packedSize(`../../src/doctiny/weights/${model}.onnx`)
  expect(reader).toBeLessThan(4_800_000)
  const comparison = await packedSize("@llamaindex/liteparse-wasm/liteparse_wasm_bg.wasm")
  expect(comparison).toBeLessThan(8_600_000)
})

test("PDF layout, precise selections, figure ZIP and all three pages", async ({ page }) => {
  await page.goto("./#/app")
  const exportButton = page.getByRole("button", { name: "Export" })
  await expect(exportButton).toBeEnabled()
  await expect(page.getByRole("heading", { name: "alpine-lakes.pdf" })).toBeVisible()
  const result = page.locator(".code-view")
  await expect(result).toContainText("# Alpine Lake Survey")
  await expect(result).not.toContainText("FIELD NOTES")
  await expect(result).toContainText("![Figure 1](images/page-1-figure-1.png)")
  await expect(page.locator(".paper .region")).toHaveCount(8)
  await page.getByRole("button", { name: "Show heading 1 in output" }).click()
  await expect(result.locator("[data-active=true]")).toContainText("Alpine Lake Survey")
  await result.getByText("## Field measurements").click()
  await expect(page.locator(".region[data-active=true]")).toHaveAttribute("data-kind", "heading")
  await page.getByRole("button", { name: "Zoom in" }).click()
  await expect(page.locator(".zoom")).toContainText("125%")
  await page.getByRole("button", { name: "Fit page" }).click()
  await expect(page.locator(".zoom")).toContainText("100%")
  await page.getByRole("button", { name: "Preview Markdown" }).click()
  await expect(page.getByRole("cell", { name: "Central basin" })).toBeVisible()
  await expect(page.locator(".page-preview figure img")).toHaveAttribute("src", /^blob:/)
  await page.getByRole("button", { name: "Preview Markdown" }).click()

  await exportButton.click()
  const downloading = page.waitForEvent("download")
  await page.getByRole("menuitem", { name: /Markdown/ }).click()
  const zip = await downloading
  expect(zip.suggestedFilename()).toBe("alpine-lakes.zip")
  const entries = unzipSync(await readFile(await zip.path()))
  expect(strFromU8(entries["alpine-lakes.md"])).toContain("Station log")
  expect([...entries["images/page-1-figure-1.png"].slice(0, 4)]).toEqual([137, 80, 78, 71])

  await page.getByRole("switch", { name: "Headers and footers" }).click()
  await expect(result).toContainText("ALPINE RESEARCH SERIES")
  await page.getByRole("switch", { name: "Extract figures" }).click()
  await expect(result).not.toContainText("![Figure")
  await page.getByRole("button", { name: "Next page" }).click()
  await expect(result).toContainText("Reading the water")
  await page.getByRole("button", { name: "Next page" }).click()
  await expect(result).toContainText("Station log")
  await expect(page.getByRole("button", { name: "Next page" })).toBeDisabled()
  await page.getByRole("tab", { name: "JSON" }).click()
  await expect(result).toContainText('"number": 3')
  await page.getByRole("tab", { name: "Text" }).click()
  await expect(result).not.toContainText("##")
  await expect(result).toContainText("Station log")
  await page.getByRole("button", { name: "Previous page" }).click()
  await expect(result).toContainText("Observation protocol")
})

test("a local invoice runs all six models with no document uploads", async ({ page, requests }) => {
  await page.goto("./")
  const picker = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Open a file" }).click()
  await (await picker).setFiles({
    name: "client-private.png",
    mimeType: "image/png",
    buffer: await readFile(sample("studio-invoice.png")),
  })
  await expect(page.locator(".code-view")).toContainText("$1,510.00")
  await expect(page.locator(".result-foot")).toContainText("OCR")
  await expect(page.locator(".paper [data-kind=table]")).toHaveCount(1)
  expect(requests.filter((r) => r.endsWith(".onnx.gz"))).toHaveLength(6)
  expect(requests.filter((r) => r.endsWith(".wasm.gz"))).toEqual([
    expect.stringMatching(/\/ort-wasm-[^/]+\.wasm\.gz$/),
  ])
  expect(requests.join(" ")).not.toContain("client-private")
  expect(page.url()).not.toContain("private")
  await page.getByRole("button", { name: "Export" }).click()
  const event = page.waitForEvent("download")
  await page.getByRole("menuitem", { name: /JSON/ }).click()
  const file = await event
  expect(file.suggestedFilename()).toBe("client-private.json")
  const text = await readFile(await file.path(), "utf8")
  const data = JSON.parse(text)
  expect(data.pages).toHaveLength(1)
  expect(data.pages[0].source).toBe("ocr")
  expect(text).toContain("Cover design")
  expect(text).not.toContain("client-private")
  await page.getByRole("button", { name: "Close document" }).click()
  await expect(page.getByRole("heading", { name: "Open a document" })).toBeVisible()
  await expect(page.locator(".code-view")).toHaveCount(0)
})

test("a dropped sideways image uses orientation and stays selectable", async ({ page }) => {
  await page.goto("./")
  await page.locator(".hero").waitFor()
  const bytes = await readFile(sample("rotated-letter.jpg"))
  await page.evaluate((encoded) => {
    const data = new DataTransfer()
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
    data.items.add(new File([bytes], "sideways.jpg", { type: "image/jpeg" }))
    for (const type of ["dragover", "drop"])
      window.dispatchEvent(new DragEvent(type, { dataTransfer: data, cancelable: true }))
  }, bytes.toString("base64"))
  await expect(page.locator(".code-view")).toContainText("Dear Morgan")
  await expect(page.locator(".result-foot")).toContainText("-90°")
  await page.getByRole("button", { name: "Layout", exact: true }).click()
  await expect(page.locator(".region")).toHaveCount(0)
  await page.locator(".code-view").getByText("Dear Morgan,").click()
  await expect(page.locator(".region[data-active=true]")).toHaveCount(1)
})

test("cancellation, malformed files and reopening the same document", async ({ page }) => {
  await page.goto("./#/app")
  await page.locator(".file-actions .cancel").click()
  await expect(page.getByText("Processing cancelled").first()).toBeVisible()
  await expect(page.getByRole("button", { name: "Export" })).toBeDisabled()
  await page.getByRole("button", { name: "Try again" }).click()
  await expect(page.locator(".code-view")).toContainText("Alpine Lake Survey")
  const input = page.locator("input[type=file]")
  for (const [content, expected] of [
    ["", "empty"],
    ["not an image", "Unsupported file"],
    ["%PDF-1.5 broken", "Could not open this PDF"],
  ]) {
    await input.setInputFiles({
      name: "broken.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(content),
    })
    await expect(page.locator(".page-status")).toContainText(expected)
  }
  await input.setInputFiles(sample("studio-invoice.png"))
  await expect(page.locator(".code-view")).toContainText("Birch Studio")
  await input.setInputFiles(sample("studio-invoice.png"))
  await expect(page.locator(".code-view")).toContainText("Birch Studio")
})
