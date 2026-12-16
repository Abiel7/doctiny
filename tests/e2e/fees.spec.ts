import { readFile } from "node:fs/promises"
import type { Page } from "../../web/src/ocr/document"
import { expect, sample, test } from "./site"

test("the scanned fee schedule exports percentages and dates in separate columns", async ({
  page,
}) => {
  await page.goto("./")
  await page.locator('input[type="file"]').first().setInputFiles(sample("oslo-baerum.pdf"))
  await expect(page.getByRole("heading", { name: "oslo-baerum.pdf" })).toBeVisible()
  await page.getByRole("button", { name: "Export" }).click()
  const download = page.waitForEvent("download")
  await page.getByRole("menuitem", { name: /JSON/ }).click()
  const { pages }: { pages: Page[] } = JSON.parse(
    await readFile(await (await download).path(), "utf8"),
  )
  expect(pages).toHaveLength(6)
  expect(pages[3].source).toBe("pdf")
  const rates = pages[3].blocks.flatMap((b) => {
    if (b.kind !== "table") return []
    return b.table.cells
      .filter((c) => c.column === 5 && c.text.endsWith("%") && c.row > 0)
      .map((rate) => [
        rate.text,
        b.table.cells.find((c) => c.row === rate.row && c.column === 6)?.text,
      ])
  })
  expect(rates).toHaveLength(8)
  expect(rates).toContainEqual(["-67%", "Fra 01.01.2026"])
  expect(rates).toContainEqual(["0%", "Fra 01.01.2025"])
  expect(pages[5].source).toBe("ocr")
  const block = pages[5].blocks.find((b) => b.kind === "table")
  if (!block) throw new Error("Missing fee table")
  expect(block.table.columns).toBe(7)
  const column = (index: number) =>
    block.table.cells.filter((c) => c.column === index).map((c) => c.text)
  expect(column(5).filter(Boolean)).toEqual([
    "Endring i %",
    "2,60%",
    "2,60%",
    "2,60%",
    "7,34%",
    "0,00%",
    "0,00%",
    "0,00%",
    "2,60%",
    "2,60%",
    "2,60%",
    "9,95%",
    "2,60%",
    "2,60%",
    "2,60%",
  ])
  expect(column(6).filter(Boolean)).toEqual(["Merknad", ...Array(16).fill("Fra 01.01.2026")])
})
