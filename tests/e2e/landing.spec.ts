import { readFile } from "node:fs/promises"
import AxeBuilder from "@axe-core/playwright"
import type { Page } from "@playwright/test"
import { unzipSync } from "fflate"
import { expect, test } from "./site"

test("a single press plays the physical scan then reveals a real example", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "VP9 alpha playback is optional on other engines.")
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.goto("./")
  const machine = page.locator(".machine")
  await page.getByRole("button", { name: "Scan the alpine report" }).click()
  await expect(machine).toHaveAttribute("data-playing", "true")
  await expect(machine).toHaveAttribute("data-scanning", "false")
  await expect(page.getByRole("heading", { name: /Take it/ })).toBeInViewport()
  await expect(page.locator(".code-view")).toContainText("Alpine Lake Survey")
})

test("reduced motion, keyboard activation, switching examples and opening the app", async ({
  page,
  requests,
}) => {
  await page.goto("./")
  const key = page.getByRole("button", { name: "Scan the alpine report" })
  await key.focus()
  await page.keyboard.press("Enter")
  await expect(page.locator(".machine")).toHaveAttribute("data-scanning", "false")
  await expect(page.getByRole("heading", { name: /Take it/ })).toBeInViewport()
  expect(requests.some((r) => r.endsWith(".webm"))).toBe(false)
  await page.getByRole("button", { name: "Invoice", exact: true }).click()
  await expect(page.locator(".code-view")).toContainText("$1,510.00")
  await page.getByRole("tab", { name: "JSON" }).click()
  await expect(page.locator(".code-view")).toContainText('"kind": "table"')
  await page.getByRole("link", { name: "Explore in app" }).click()
  await expect(page.getByRole("heading", { name: "studio-invoice.png" })).toBeVisible()
  await expect(page.getByRole("tab", { name: "JSON" })).toHaveAttribute("aria-selected", "true")
  await expect(page.locator(".code-view")).toContainText("Birch Studio")
  await page.getByRole("link", { name: "How it works" }).click()
  await expect(page.getByRole("heading", { name: /Under the hood/ })).toBeInViewport()
  await page.getByRole("button", { name: "Read the page" }).click()
  await expect(page.getByText(/DocTiny checks a PDF/)).toBeVisible()
  await page.getByRole("button", { name: "Where do my files go?" }).click()
  await expect(page.getByText(/They stay in this tab/)).toBeVisible()
  await page.getByRole("button", { name: "Back to top" }).click()
  await expect(page.getByRole("heading", { name: /Paper in/ })).toBeInViewport()
})

test("phone navigation, responsive source, menu focus and drawer settings", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("./")
  await page.getByRole("button", { name: "Open menu" }).click()
  await page.getByRole("link", { name: "FAQ", exact: true }).click()
  await expect(page.getByRole("heading", { name: "FAQ." })).toBeInViewport()
  await page.getByRole("button", { name: "Back to top" }).click()
  await page.getByRole("link", { name: "Open app" }).first().click()
  await expect(page.locator(".code-view")).toContainText("Alpine Lake Survey")
  await page.getByRole("button", { name: "Original", exact: true }).click()
  await expect(page.locator(".paper img")).toBeVisible()
  await page.locator(".region").first().click()
  await expect(page.locator(".code-block[data-active=true]")).toBeVisible()
  await page.getByRole("button", { name: "Files and settings" }).click()
  await page.getByRole("switch", { name: "Headers and footers" }).click()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.locator(".code-view")).toContainText("ALPINE RESEARCH SERIES")
  await page.getByRole("button", { name: "Files and settings" }).click()
  await page.getByRole("button", { name: /Letter.*JPG/ }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.locator(".code-view")).toContainText("Summit Press")
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})

test("the public template contains the runtime and source without development files", async ({
  page,
}) => {
  await page.goto("./")
  const event = page.waitForEvent("download")
  await page.getByRole("link", { name: "Source code", exact: true }).click()
  const file = await event
  expect(file.suggestedFilename()).toBe("doctiny-template.zip")
  const files = Object.keys(unzipSync(await readFile(await file.path())))
  const manifest = (await readFile("template-files.txt", "utf8")).trim().split(/\r?\n/)
  expect(files.toSorted()).toEqual(manifest.map((path) => `doctiny/${path}`).toSorted())
  expect(files).toContain("doctiny/README.md")
  expect(files).toContain("doctiny/web/src/main.tsx")
  expect(files).toContain("doctiny/src/doctiny/cli.py")
  expect(files).toContain("doctiny/web/public/samples/oslo-baerum.pdf")
  expect(files).toContain("doctiny/web/public/evaluations/norway.json")
  expect(files.filter((path) => path.endsWith(".onnx"))).toHaveLength(6)
  expect(files.every((path) => path.startsWith("doctiny/") && !path.includes(".."))).toBeTruthy()
  expect(files.join("\n")).not.toMatch(
    /\.agents|\.claude|\.env|node_modules|\.venv|skills-lock|\.cache-art|__pycache__/,
  )
})

async function checkAccessibility(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze()
  const violations = results.violations.map((issue) => ({
    id: issue.id,
    first: issue.nodes[0]?.target,
    reason: issue.nodes[0]?.failureSummary,
  }))
  expect(violations).toEqual([])
}

test("visible landing and workspace pass automated WCAG A/AA checks", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Run the axe audit once.")
  await page.goto("./")
  await page.getByRole("button", { name: "Try a sample" }).click()
  await expect(page.locator(".code-view")).toContainText("Survey overview")
  await checkAccessibility(page)
  await page.getByRole("link", { name: "Explore in app" }).click()
  await expect(page.getByRole("button", { name: "Export" })).toBeEnabled()
  await checkAccessibility(page)
})
