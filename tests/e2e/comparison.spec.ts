import { readFile } from "node:fs/promises"
import AxeBuilder from "@axe-core/playwright"
import type { Page } from "@playwright/test"
import { expect, sample, test } from "./site"

test("inspect the Oslo welfare tables, download the run and keep the page in the reader", async ({
  page,
  requests,
}) => {
  await page.goto("./")
  await page.getByRole("link", { name: "Compare", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Oslo · Parking zones" })).toBeVisible()
  await expect(page.getByText("Saved run", { exact: true })).toBeVisible()
  await page.getByRole("tab", { name: "All pages" }).click()
  await expect(page.locator(".score-totals .metric-value")).toHaveText(["48 / 48", "48 / 48"])
  await page.getByRole("button", { name: /Oslo · Welfare charges/ }).click()
  await expect(page.getByRole("heading", { name: "Oslo · Welfare charges" })).toBeVisible()
  const tables = page.getByRole("row", { name: /Separate tables/ })
  await expect(tables.getByRole("cell")).toHaveText(["Passed", "Passed"])
  await page.getByRole("button", { name: "Enlarge original" }).click()
  await expect(page.getByRole("dialog").getByRole("img")).toHaveAttribute("src", /norway-3\.webp$/)
  await page.keyboard.press("Escape")
  await page.getByRole("tab", { name: "Markdown" }).click()
  for (const name of ["Indra Tiny", "OCRia-nano-1.5"]) {
    const view = page.getByRole("region", { name, exact: true })
    await expect(view.locator("pre")).toContainText("Barn 6-10 år")
    await expect(view.locator("pre")).toContainText("Lassonløkken")
    await expect(view.locator("table")).toHaveCount(0)
  }
  const next = page.waitForEvent("download")
  await page.getByRole("button", { name: "Results JSON" }).click()
  const file = await next
  expect(file.suggestedFilename()).toBe("oslo-baerum-comparison.json")
  expect(await readFile(await file.path(), "utf8")).toBe(
    await readFile("web/public/evaluations/norway.json", "utf8"),
  )
  await page.getByRole("button", { name: "How we test" }).click()
  await expect(page.getByRole("dialog")).toContainText("Eight checks per example page")
  await page.getByRole("button", { name: "Close dialog" }).click()
  await page.getByRole("button", { name: "Run both" }).click()
  await expect(page.getByRole("dialog")).toContainText("55 MB")
  await page.getByRole("button", { name: "Cancel" }).click()
  expect(requests.some((path) => /\.(onnx|wasm)(\.gz)?(\?|$)/.test(path))).toBe(false)
  await page.getByRole("link", { name: "Open in reader" }).click()
  await expect(page.locator(".code-view")).toContainText("Velferdsetaten")
  await page.getByRole("button", { name: "Preview Markdown" }).click()
  await expect(page.locator(".page-preview table")).toHaveCount(2)
  await expect(page.getByRole("row", { name: /Barn 6-10 år/ }).getByRole("cell")).toHaveText([
    "Barn 6-10 år",
    "4 267",
  ])
  await page.getByRole("tab", { name: "Text" }).click()
  await page.getByRole("button", { name: "Previous page" }).click()
  await page.getByRole("link", { name: "Compare", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Bærum · Land use" })).toBeVisible()
})

test("private file selection, cancellation and returning to the saved run", async ({
  page,
  requests,
}) => {
  await page.goto("./#/compare")
  const picker = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Test a file" }).click()
  await (await picker).setFiles({
    name: "confidential.pdf",
    mimeType: "application/pdf",
    buffer: await readFile(sample("oslo-baerum.pdf")),
  })
  await expect(page.getByRole("heading", { name: "confidential.pdf" })).toBeVisible()
  await expect(page.getByText("Saved run", { exact: true })).toHaveCount(0)
  await page.getByRole("button", { name: "Run both" }).click()
  await page.getByRole("button", { name: "Start evaluation" }).click()
  await page.getByRole("button", { name: "Stop", exact: true }).click()
  await expect(page.getByText("Evaluation stopped.")).toBeVisible()
  expect(page.url()).not.toContain("confidential")
  expect(requests.join(" ")).not.toContain("confidential")
  expect(requests.every((path) => !path.includes("/studio/"))).toBe(true)
  await page.getByRole("button", { name: "Close file", exact: true }).click()
  await expect(page.getByText("Saved run", { exact: true })).toBeVisible()
  await expect(page.getByText("Evaluation stopped.")).toHaveCount(0)
})

test("a damaged model download leaves the saved run available", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Check the pinned model loader once.")
  let intercepted = 0
  await context.route(
    "https://huggingface.co/llamaindex/OCRia-nano/resolve/v1.5.1/**",
    async (route) => {
      expect(route.request().method()).toBe("GET")
      intercepted++
      await route.fulfill({
        body: "truncated",
        headers: { "access-control-allow-origin": "*" },
      })
    },
  )
  await page.goto("./#/compare?sample=forms")
  await page.getByRole("button", { name: "Run both" }).click()
  expect(intercepted).toBe(0)
  await page.getByRole("button", { name: "Start evaluation" }).click()
  await expect(page.getByText(/Couldn’t load the OCRia-nano models/)).toBeVisible({
    timeout: 90000,
  })
  await expect(page.locator(".run-status")).toHaveText("Saved run")
  expect(intercepted).toBeGreaterThan(0)
})

test("phone navigation reaches each packet and keeps the results within the viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("./")
  await page.getByRole("button", { name: "Open menu" }).click()
  await page.getByRole("link", { name: "Compare", exact: true }).click()
  await page.getByRole("button", { name: /Research papers/ }).click()
  await page.getByRole("button", { name: "Next page" }).click()
  await expect(page.getByRole("heading", { name: "ParseBench · Scoring" })).toBeVisible()
  await expect(page.locator(".checks-grid .metric-value")).toHaveText(["7 / 8", "7 / 8"])
  await expect(page.getByRole("row", { name: /Mathematical labels/ }).getByRole("cell")).toHaveText(
    ["Missed", "Passed"],
  )
  await expect(page.getByRole("row", { name: /Simple-text row/ }).getByRole("cell")).toHaveText([
    "Passed",
    "Missed",
  ])
  await page.getByRole("button", { name: /Tables & scans/ }).click()
  await expect(page.getByRole("heading", { name: "Expense schedules" })).toBeVisible()
  await page.setViewportSize({ width: 320, height: 680 })
  for (const name of ["Checks", "Markdown", "All pages"]) {
    await page.getByRole("tab", { name }).click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  }
  await expect(page.locator(".score-totals .metric-value")).toHaveText(["16 / 16", "16 / 16"])
})

async function audit(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze()
  expect(violations.map((v) => [v.id, v.nodes[0]?.target, v.nodes[0]?.failureSummary])).toEqual([])
}
test("comparison views and download notice pass automated WCAG A/AA checks", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Run the axe audit once.")
  await page.goto("./#/compare")
  await expect(page.locator(".checks-grid")).toBeVisible()
  await audit(page)
  await page.getByRole("tab", { name: "All pages" }).click()
  await audit(page)
  await page.getByRole("tab", { name: "Markdown" }).click()
  await audit(page)
  await page.getByRole("button", { name: "Run both" }).click()
  await expect(page.getByRole("dialog")).toBeVisible()
  await audit(page)
})
