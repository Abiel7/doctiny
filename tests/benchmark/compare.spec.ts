import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { basename, join } from "node:path"
import { expect, test } from "@playwright/test"
import { evaluate } from "../../web/src/compare/checks"
import { cases, suiteIds } from "../../web/src/compare/suites"
import { sampleById } from "../../web/src/documents/samples"

const modelRoot = "https://huggingface.co/llamaindex/OCRia-nano/resolve/v1.5.1/"
const local = process.env.DOCTINY_NANO_DIR

// Explicit research task, separate from the offline test suite. Use the
// app's browser workers, both on the identical PDF. Never simulate inference.
for (const id of suiteIds) {
  const sample = sampleById(id)
  test(`evaluate ${sample.filename}`, async ({ page, context, baseURL }) => {
    await context.route("**/*", async (route) => {
      const request = route.request()
      if (request.method() !== "GET") return route.abort()
      const url = request.url()
      if (url.startsWith(baseURL ?? "http://127.0.0.1:45373/")) return route.continue()
      if (!url.startsWith(modelRoot)) return route.abort()
      if (!local) return route.continue()
      const file = basename(new URL(url).pathname)
      if (!/^[a-z_.]+$/.test(file)) return route.abort()
      await route.fulfill({
        path: join(local, file),
        headers: { "access-control-allow-origin": "*" },
      })
    })
    // Only the comparison engine is measured. The landing demo stays offscreen.
    await page.goto("./")
    const result = await page.evaluate(async (filename) => {
      const path = "/web/src/compare/run.ts"
      const { compare }: typeof import("../../web/src/compare/run") = await import(path)
      const resp = await fetch(`./samples/${filename}`)
      if (!resp.ok) throw new Error("Could not load input")
      const file = new File([await resp.blob()], filename, { type: "application/pdf" })
      return (await compare(file, new AbortController().signal, () => undefined)).result
    }, sample.filename)
    const bytes = await readFile(join("web/public/samples", sample.filename))
    expect(result.sha256).toBe(createHash("sha256").update(bytes).digest("hex"))
    for (const engine of ["indra", "nano"] as const) {
      expect(result[engine]).toHaveLength(sample.pages)
      expect(result[engine].every((m) => m.trim().length > 0)).toBe(true)
      const scores = cases[id].map(
        ({ checks }, i) => evaluate(result[engine][i], checks).filter(Boolean).length,
      )
      console.log(`${result.engines[engine]} · passed per page: ${scores.join(", ")}`)
    }
    const output = process.env.DOCTINY_RESULTS_DIR ?? "web/public/evaluations"
    await mkdir(output, { recursive: true })
    await writeFile(join(output, `${id}.json`), `${JSON.stringify(result, null, 2)}\n`)
  })
}
