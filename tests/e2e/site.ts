import { resolve } from "node:path"
import { test as base, expect } from "@playwright/test"

export const sample = (filename: string) => resolve("dist", "samples", filename)

// The production build runs under a path prefix on loopback. No remote
// dependencies or document uploads are allowed, even for worker requests.
export const test = base.extend<{ requests: string[] }>({
  requests: [
    async ({ context, baseURL }, use) => {
      const requests: string[] = []
      const failures: string[] = []
      context.on("page", (page) => page.on("pageerror", (error) => failures.push(error.message)))
      context.on("response", (response) => {
        if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`)
      })
      await context.route("**/*", async (route) => {
        const req = route.request()
        const url = new URL(req.url())
        if (url.protocol === "blob:" || url.protocol === "data:") return route.continue()
        if (!baseURL || !url.href.startsWith(baseURL) || req.method() !== "GET") {
          failures.push(`Unexpected ${req.method()} ${url.href}`)
          return route.abort()
        }
        requests.push(url.pathname + url.search)
        await route.continue()
      })
      await use(requests)
      expect(failures).toEqual([])
    },
    { auto: true },
  ],
})
export { expect }
