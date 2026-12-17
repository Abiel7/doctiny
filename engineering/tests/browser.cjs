/* Run from the service root with Playwright installed. Uses a fresh fictional database. */
const { chromium } = require(
  process.env.PLAYWRIGHT_MODULE || "@playwright/test",
);
const { spawn, execFileSync } = require("node:child_process");
const { mkdtempSync, rmSync, readFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const assert = require("node:assert/strict");
const root = mkdtempSync(join(tmpdir(), "register-smoke-"));
const data = join(root, "training");
const port = Number(process.env.SMOKE_PORT || 18765);
const base = "http://127.0.0.1:" + port;
const teamBase = "http://127.0.0.1:" + (port + 1);
const local = spawn(
  "doctiny-drawings",
  ["--data", join(root, "local"), "serve", "--port", String(port)],
  { stdio: "inherit" },
);
const service = spawn(
  "python",
  ["tests/demo.py", "--data", data, "--port", String(port + 1)],
  { stdio: "inherit" },
);
async function ready(service, base) {
  for (let i = 0; i < 150; i++) {
    if (service.exitCode !== null) throw Error("Service failed");
    try {
      if ((await fetch(base + "/healthz")).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw Error("Service did not become ready");
}
(async () => {
  let browser, page;
  const errors = [];
  try {
    await Promise.all([ready(local, base), ready(service, teamBase)]);
    browser = await chromium.launch({ args: ["--disable-gpu"] });
    page = await browser.newPage({ viewport: { width: 1440, height: 930 } });
    page.setDefaultTimeout(6500);
    const el = (s) => page.locator(s);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("response", (r) => {
      if (r.status() >= 400) errors.push(r.status() + " " + r.url());
    });
    const act = async (name) => {
      await el('body:not([aria-busy]) [data-act="' + name + '"]')
        .first()
        .click();
      await el("body:not([aria-busy])").waitFor();
    };
    const signin = async (role) => {
      await page.goto(teamBase);
      await el("[name=keyfile]").setInputFiles(join(data, role + ".key"));
      await el("#access button").click();
      if (role === "reviewer") await el(".drop-area").waitFor();
      else await el("#canvas-before img").waitFor();
    };
    page.on("request", (r) => {
      if (r.url().startsWith(base + "/") && r.headers().authorization)
        errors.push("Local reader sent a credential");
    });
    await page.goto(base);
    await el(".drop-area").waitFor();
    assert.equal(
      await el("[name=keyfile], [name=key], #dialog[open]").count(),
      0,
    );
    assert.equal(await el("[data-act=logout]").isVisible(), false);
    const shot = async (name) => {
      if (process.env.SMOKE_SHOTS)
        await page.screenshot({
          path: join(process.env.SMOKE_SHOTS, name + ".png"),
        });
    };
    await shot("single-start");
    const drop = await page.evaluateHandle(
      (bytes) => {
        const dt = new DataTransfer();
        dt.items.add(
          new File([new Uint8Array(bytes)], "Training.pdf", {
            type: "application/pdf",
          }),
        );
        return dt;
      },
      [...readFileSync("example/before.pdf")],
    );
    await el(".drop-area").dispatchEvent("dragover", { dataTransfer: drop });
    await el(".drop-area").dispatchEvent("drop", { dataTransfer: drop });
    await drop.dispose();
    await el("#drawing-paper img").waitFor();
    await el("#tag-results .tag-row").first().waitFor();
    assert.match(await el("#page-text").textContent(), /DISTRIBUTION/);
    await el("#tag-results button").filter({ hasText: "P-101" }).click();
    await el("#tag-marks .current").waitFor();
    assert.equal(await el("#page-text mark").textContent(), "P-101");
    await act("reader-fit");
    await shot("single-ready");
    await el("#tag-scope").selectOption("all");
    await el("#tag-query").fill("xv-114");
    await page.waitForFunction(
      () => document.querySelector("#tag-count").textContent === "3",
    );
    await el("#tag-results button").last().click();
    await el("#drawing-paper img[alt$='page 2']").waitFor();
    await el("#page-text mark").waitFor();
    assert.match(await el("#page-text").textContent(), /RETURN/);
    const tagLocation = async () =>
      el("#tag-marks .current").getAttribute("style");
    const second = await tagLocation();
    await el("#tag-results button").nth(1).click();
    assert.notEqual(await tagLocation(), second);
    assert.equal(await el("#drawing-number").inputValue(), "2");
    await shot("single-focus");
    for (const w of [1024, 768, 390]) {
      await page.setViewportSize({ width: w, height: 850 });
      assert(
        await page.evaluate(
          () =>
            document.body.scrollWidth <= innerWidth &&
            document.querySelector(".reader").scrollWidth <= innerWidth,
        ),
      );
    }
    await shot("single-mobile");
    await page.setViewportSize({ width: 1440, height: 930 });
    await act("reader-prev");
    await act("reader-next");
    await act("reader-prev");
    await el("#drawing-paper img[alt$='page 1']").waitFor();
    await el("#page-text pre").first().waitFor();
    assert.match(await el("#page-text").textContent(), /DISTRIBUTION/);
    await act("reader-export");
    const csvPending = page.waitForEvent("download");
    await act("reader-save-csv");
    const csv = await csvPending;
    assert.equal(csv.suggestedFilename(), "Training.csv");
    assert.equal(
      readFileSync(await csv.path(), "utf8").match(/XV-114/g).length,
      3,
    );
    await page.reload();
    await el(".drop-area").waitFor();
    assert.equal(await el("#login").count(), 0);
    await el(".pack").filter({ hasText: "Training.pdf" }).click();
    await el("#drawing-paper img").waitFor();
    // Exercise the file picker and jump ahead while the worker is still reading.
    const [scan, large] = [join(root, "scan.pdf"), join(root, "large.pdf")];
    execFileSync("python", [
      "-c",
      `
import sys
from pathlib import Path
sys.path.insert(0, 'tests')
from test_extract import image_page
from test_workflow import pdf
Path(sys.argv[1]).write_bytes(image_page().read())
Path(sys.argv[2]).write_bytes(pdf(*[[f"FT-{n:04}", f"Drawing number {n}"] for n in range(1,401)]).read())
`,
      scan,
      large,
    ]);
    const choose = async (file) => {
      const pending = page.waitForEvent("filechooser");
      await act("open-pdf");
      await (await pending).setFiles(file);
    };
    await choose(scan);
    await el("#drawing-paper img[alt^='scan.pdf']").waitFor();
    await el("#tag-results button").first().waitFor({ timeout: 20000 });
    assert.equal(await el("#text-source").textContent(), "OCR");
    await el("#tag-results button").first().click();
    await el("#page-text mark").waitFor();
    assert.equal(
      await el("#page-text mark").textContent(),
      await el("#tag-results code").first().textContent(),
    );
    await choose(large);
    await el("#drawing-paper img[alt^='large.pdf']").waitFor();
    await el("#drawing-number").fill("400");
    await el("#drawing-number").press("Enter");
    await el("#drawing-paper img[alt$='page 400']").waitFor();
    await el("#tag-results button").filter({ hasText: "FT-0400" }).waitFor();
    assert.match(await el("#page-text").textContent(), /Drawing number 400/);
    console.log(
      "PASS. Scan, OCR highlight, page 400 via direct jump.",
      await el("#reader-progress").textContent(),
    );
    await el("[data-act=reader-export]:enabled").waitFor({ timeout: 30000 });
    await act("reader-export");
    const jsonPending = page.waitForEvent("download");
    await act("reader-save-json");
    const json = JSON.parse(
      readFileSync(await (await jsonPending).path(), "utf8"),
    );
    assert.equal(json.pages.length, 400);
    assert.equal(json.pages[399].occurrences[0].tag, "FT-0400");
    await act("new");
    for (const name of ["before", "after"])
      await el("#dialog [name=" + name + "]").setInputFiles(
        "example/" + name + ".pdf",
      );
    await el("#dialog [name=mapping]").setInputFiles("example/manifest.json");
    await page.waitForFunction(
      () => document.querySelector("[name=after_revision]").value === "B",
    );
    await el("#dialog button.solid").click();
    await el("#canvas-before img").waitFor();
    await el("[data-act=get-draft]").waitFor();
    assert.equal(await el("[data-act=submit]").count(), 0);
    await signin("reviewer");
    await act("package-0");
    await el("#canvas-before img").waitFor();
    console.log(
      "PASS. PDF drop, drawing, text, duplicate tag locations, search, zoom, navigation, CSV and reopen.",
    );
    for (const w of [1440, 1024, 768, 390]) {
      await page.setViewportSize({ width: w, height: 930 });
      assert(
        await page.evaluate(() => document.body.scrollWidth <= innerWidth),
      );
    }
    await page.setViewportSize({ width: 1440, height: 930 });
    await act("clock");
    await el("#region").selectOption("0");
    await el("#canvas-after img").waitFor();
    await el("#region").selectOption("-1");
    await act("zoom");
    await el("#canvas-before img").waitFor();
    assert(await el("#canvas-before .highlight").isVisible());
    await act("zoom");
    await act("manual");
    await el("#canvas-before img").waitFor();
    await act("mark-before");
    const area = await el("#canvas-before .paper").boundingBox();
    await page.mouse.move(area.x + 20, area.y + 20);
    await page.mouse.down();
    await page.mouse.move(area.x + 75, area.y + 36);
    await page.mouse.up();
    assert(await el("#canvas-before .highlight").isVisible());
    await act("remove");
    await el("[name=reason]").fill(
      "Training example. Verified both drawing IDs.",
    );
    await act("record");
    await act("draft");
    assert.equal(await el("#count").textContent(), "1 / 7");
    await act("matches");
    await el("#dialog button.solid").click();
    await el("#dialog").waitFor({ state: "hidden" });
    assert.equal(await el("#count").textContent(), "7 / 7");
    await el("#note").fill(
      "Training check of visible differences and sheet pairing.",
    );
    await act("finish");
    assert.equal(await el("#sheet").inputValue(), "2");
    await el("#loc-after").selectOption({ index: 1 });
    await el("[name=outcome]").selectOption("unchanged");
    await el("[name=reason]").fill(
      "Checked both occurrences and both issues in this training exercise.",
    );
    for (let i = 0; i < 6; i++) await act("record");
    await el("#note").fill(
      "Training check of visible differences and sheet pairing.",
    );
    await act("finish");
    await act("tab-history");
    await act("time");
    await el("#dialog [name=seconds]").fill("62");
    await el("#dialog [name=reason]").fill("External training check");
    const submitDialog = async () => {
      await el("#dialog button.solid").click();
      await el("#dialog").waitFor({ state: "hidden" });
      await el("body:not([aria-busy])").waitFor();
    };
    await submitDialog();
    await act("submit");
    await el("#dialog [name=note]").fill("Ready for training approval");
    await submitDialog();
    await act("logout");
    await el("#login").waitFor();
    await signin("approver");
    await act("clock");
    await act("approve");
    await el("#dialog [name=note]").fill("Fictional workflow exercise");
    await submitDialog();
    await act("export");
    const pin = await el("#dialog code").textContent();
    const pending = page.waitForEvent("download");
    await act("get-zip");
    const download = await pending;
    const file = join(root, "export.zip");
    await download.saveAs(file);
    console.log(
      execFileSync("doctiny-drawings", ["verify", file, "--digest", pin], {
        encoding: "utf8",
      }),
    );
    await act("close");
    await act("logout");
    await el("#login").waitFor();
    await signin("reviewer");
    await act("new");
    for (const name of ["before", "after"])
      await el("#dialog [name=" + name + "]").setInputFiles(
        "example/" + name + ".pdf",
      );
    await el("#dialog [name=mapping]").setInputFiles("example/manifest.json");
    await page.waitForFunction(
      () => document.querySelector("[name=after_revision]").value === "B",
    );
    await submitDialog();
    await el("#canvas-after img").waitFor();
    assert.equal(await el("#count").textContent(), "0 / 7");
    assert.deepEqual(errors, []);
    console.log(
      "PASS. Revisions, evidence, clock, draft, approval, verified ZIP, new intake and four widths.",
    );
  } catch (e) {
    if (page)
      console.log(
        "UI message",
        await page
          .locator("#notice")
          .textContent({ timeout: 500 })
          .catch(() => ""),
        errors,
      );
    throw e;
  } finally {
    if (browser) await browser.close();
    await Promise.all(
      [local, service].map(async (proc) => {
        if (proc.exitCode === null) {
          const stopped = new Promise((done) => proc.once("exit", done));
          proc.kill("SIGTERM");
          await stopped;
        }
      }),
    );
    rmSync(root, { force: true, recursive: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
