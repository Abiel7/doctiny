import { readFile, writeFile } from "node:fs/promises"
import { expect, test } from "@playwright/test"

test.use({ launchOptions: { args: ["--disable-gpu", "--disable-webgpu"] } })

test("read the CPU benchmark scans locally in Chromium", async ({ page, context, baseURL }) => {
  test.skip(!process.env.DOCTINY_CPU_EVAL, "Run scripts/cpu_eval.py --prepare first")
  const unexpected: string[] = []
  await context.route("**/*", (route) => {
    const request = route.request()
    if (baseURL && request.url().startsWith(baseURL) && request.method() === "GET")
      return route.continue()
    unexpected.push(request.url())
    return route.abort()
  })
  // Load the real reader without starting the animated landing demo alongside it.
  await page.route("**/cpu-eval.html", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>CPU OCR</title>" }),
  )
  await page.goto("./cpu-eval.html")
  const dir = ".cache-art/cpu-eval"
  const results: Record<string, { text: string; markdown: string }> = {}
  for (const key of ["charges", "meters", "paper", "reservoir", "parking", "households"]) {
    const name = `${key}.png`
    const bytes = (await readFile(`${dir}/inputs/${name}`)).toString("base64")
    results[key] = await page.evaluate(
      async ({ name, bytes }) => {
        const reader = "/web/src/ocr/read.ts"
        const settings = "/web/src/ocr/document.ts"
        const output = "/web/src/documents/output.ts"
        const { readDocument }: typeof import("../../web/src/ocr/read") = await import(reader)
        const { defaults }: typeof import("../../web/src/ocr/document") = await import(settings)
        const { pageText, filtered }: typeof import("../../web/src/documents/output") =
          await import(output)
        const file = new File([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], name)
        const pages: { text: string; markdown: string }[] = []
        await readDocument({
          file,
          settings: defaults,
          signal: new AbortController().signal,
          onProgress() {},
          onPage({ page }) {
            if (page.source !== "ocr") throw new Error("Expected an image-only input")
            pages.push({
              text: page.blocks.flatMap((b) => b.lines.map((line) => line.text)).join(" "),
              markdown: pageText(
                filtered(page, { ...defaults, includeFigures: false }),
                "markdown",
              ),
            })
          },
        })
        if (pages.length !== 1 || !pages[0].text) throw new Error(`Missing OCR output for ${name}`)
        return pages[0]
      },
      { name, bytes },
    )
  }
  expect(unexpected).toEqual([])
  await writeFile(`${dir}/chromium.json`, JSON.stringify(results))
})
