import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { checkPractice } from "./practice.mjs";

const frontend = fileURLToPath(new URL("../", import.meta.url));
const project = path.dirname(path.resolve(frontend));
const scratch = mkdtempSync(
  path.join(process.env.ORDERLENS_TEST_TMP || tmpdir(), "orderlens-qa-"),
);
const python =
  process.env.ORDERLENS_TEST_PYTHON ||
  path.join(
    project,
    ".venv",
    process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
  );
const testServer = `import sys, threading, uvicorn
server = uvicorn.Server(uvicorn.Config("app.main:app", host="127.0.0.1", port=0, use_colors=False))
def stop_on_eof():
    sys.stdin.read()
    server.should_exit = True
threading.Thread(target=stop_on_eof, daemon=True).start()
server.run()`;
const backend = spawn(python, ["-c", testServer], {
  cwd: path.join(project, "backend"),
  env: { ...process.env, ORDERLENS_DB: path.join(scratch, "audit.db") },
  stdio: ["pipe", "ignore", "pipe"],
});
const exit = once(backend, "exit");
let server, browser;
try {
  const apiOrigin = await new Promise((resolve, reject) => {
    let log = "";
    const timer = setTimeout(
      () => reject(new Error("Backend startup timed out: " + log)),
      30000,
    );
    backend.once("error", reject);
    backend.stderr.on("data", (chunk) => {
      log += chunk;
      const match = log.match(/running on (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    backend.once("exit", () => {
      clearTimeout(timer);
      reject(new Error(log));
    });
  });
  server = await preview({
    root: frontend,
    preview: { host: "127.0.0.1", port: 0, proxy: { "/api": apiOrigin } },
    logLevel: "error",
  });
  const origin = "http://127.0.0.1:" + server.httpServer.address().port;
  const executablePath =
    process.env.ORDERLENS_CHROME ||
    [
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
      "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
      "/usr/bin/google-chrome",
      "/usr/bin/chromium",
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });
  for (const lang of ["en", "tr"]) {
    const tr = lang === "tr";
    const page = await browser.newPage({ locale: tr ? "en-US" : "tr-TR" });
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(origin);
    await page.locator(".top-actions select").selectOption(lang);
    await page.reload();
    await page.waitForFunction(
      (l) => document.documentElement.lang === l,
      lang,
    );
    const titles = tr
      ? [
          "Genel bakış",
          "Siparişler",
          "Sipariş hazırlama",
          "Kargo",
          "Stok",
          "İadeler",
          "Analizler",
          "İçe / dışa aktar",
          "Ayarlar",
          "Hakkında",
        ]
      : [
          "Overview",
          "Orders",
          "Fulfillment",
          "Shipping",
          "Inventory",
          "Returns",
          "Analytics",
          "Import / Export",
          "Settings",
          "About",
        ];
    const nav = async (i) => {
      await page
        .getByRole("navigation")
        .getByRole("button", { name: titles[i], exact: true })
        .click();
      await page
        .getByRole("heading", { name: titles[i], level: 1, exact: true })
        .waitFor();
    };
    for (let i = 0; i < titles.length; i++) await nav(i);
    await nav(7);
    const button = (name) => page.getByRole("button", { name, exact: true });
    await page
      .locator("input[type=file]")
      .setInputFiles(
        path.join(project, "examples", "orders", "fictional-orders.xlsx"),
      );
    await button(tr ? "Dosyayı önizle" : "Preview file").click();
    await button(tr ? "Eşleştirmeyi doğrula" : "Validate mapping").click();
    await page
      .getByText(tr ? "20 geçerli satır · 0 hata" : "20 valid rows · 0 errors")
      .waitFor();
    await page
      .locator("input[type=file]")
      .setInputFiles(
        path.join(project, "examples", "orders", "demo-10-orders.csv"),
      );
    await button(tr ? "Dosyayı önizle" : "Preview file").click();
    await page
      .getByRole("heading", { name: tr ? "Dosya önizlemesi" : "File preview" })
      .waitFor();
    await button(tr ? "Eşleştirmeyi doğrula" : "Validate mapping").click();
    await page
      .getByText(tr ? "12 geçerli satır · 0 hata" : "12 valid rows · 0 errors")
      .waitFor();
    const confirm = async () => {
      const [res] = await Promise.all([
        page.waitForResponse((r) => r.url().endsWith("/imports/confirm")),
        button(tr ? "İçe aktarmayı onayla" : "Confirm import").click(),
      ]);
      return res.json();
    };
    const imported = await confirm();
    assert.equal(imported[tr ? "duplicate_orders" : "new_orders"], 10);
    assert.equal((await confirm()).duplicate_orders, 10);
    await page.locator("input[type=file]").setInputFiles({
      name: "invalid.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "order_id,order_item_id,order_date,sku,quantity,unit_price\nBAD,LINE,2026-12-03,SKU,1,invalid\n",
      ),
    });
    await button(tr ? "Dosyayı önizle" : "Preview file").click();
    await button(tr ? "Eşleştirmeyi doğrula" : "Validate mapping").click();
    await page
      .getByText(
        tr ? "Satır 2: Geçersiz tutar" : "Row 2: invalid monetary value",
      )
      .waitFor();
    const [errorReport] = await Promise.all([
      page.waitForEvent("download"),
      button(tr ? "Hata raporunu indir" : "Download error report").click(),
    ]);
    let report = "";
    for await (const chunk of await errorReport.createReadStream())
      report += chunk;
    assert.deepEqual(JSON.parse(report)[0].reasons, [
      tr ? "Geçersiz tutar" : "invalid monetary value",
    ]);
    assert.equal(
      await button(tr ? "İçe aktarmayı onayla" : "Confirm import").isDisabled(),
      true,
    );
    await nav(1);
    const search = page.getByPlaceholder(
      tr ? "Sipariş numarası veya SKU ara" : "Search order ID or SKU",
    );
    await search.fill("LENS-DEMO-02");
    await page.waitForFunction(
      () => document.querySelectorAll("tbody tr").length === 1,
    );
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      button("CSV").click(),
    ]);
    const stream = await download.createReadStream();
    let csv = "";
    for await (const chunk of stream) csv += chunk;
    assert.equal(csv.trim().split(/\r?\n/).length, 3);
    assert(!csv.includes("LENS-DEMO-01"));
    await button("LENS-DEMO-02").click();
    const notes = page.locator(".drawer textarea");
    await notes.fill("QA " + lang);
    const [saved] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "PATCH"),
      notes.press("Tab"),
    ]);
    assert.equal((await saved.json()).notes, "QA " + lang);
    await page.locator(".drawer-head button").click();
    await nav(2);
    assert.equal(await page.locator(".task").count(), 5);
    assert(
      !(await page
        .locator(".board")
        .innerText()
        .then((s) => s.includes("LENS-DEMO-07"))),
    );
    const card = page.locator(".task").filter({ hasText: "LENS-DEMO-01" });
    const [moved] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/fulfillment") && r.request().method() === "PATCH",
      ),
      card.getByRole("button").click(),
    ]);
    assert.equal(
      (await moved.json()).fulfillment,
      tr ? "READY_TO_SHIP" : "PREPARING",
    );
    await nav(4);
    const sku = tr ? "TOWEL" : "TEA";
    const answers = [sku, "Demo " + lang, "20"];
    const answer = async (dialog) => {
      await dialog.accept(answers.shift());
    };
    page.on("dialog", answer);
    const [added] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/inventory") && r.request().method() === "POST",
      ),
      button(tr ? "Stok kartı ekle" : "Add SKU").click(),
    ]);
    assert.equal(added.status(), 201);
    const stock = page.locator("tbody tr").filter({ hasText: sku });
    answers.push("-2");
    await stock
      .getByRole("button", { name: tr ? "Stok düzelt" : "Adjust", exact: true })
      .click();
    await stock.getByText("18", { exact: true }).first().waitFor();
    await nav(5);
    const shipped = (
      await (
        await page.request.get(
          origin + "/api/v1/orders?q=" + (tr ? "LENS-DEMO-06" : "LENS-DEMO-05"),
        )
      ).json()
    ).items[0];
    answers.push(String(shipped.id), String(shipped.items[0].id), "1");
    const [createdReturn] = await Promise.all([
      page.waitForResponse(
        (r) => r.url().endsWith("/returns") && r.request().method() === "POST",
      ),
      button(tr ? "İade kaydet" : "Record return").click(),
    ]);
    assert.equal(createdReturn.status(), 201);
    const returnId = (await createdReturn.json()).id;
    const returnRow = page.locator("tbody tr").filter({
      has: page.locator("td:first-child", { hasText: "#" + returnId }),
    });
    for (const status of ["RECEIVED", "INSPECTED", "RESTOCKED", "CLOSED"]) {
      const [changed] = await Promise.all([
        page.waitForResponse(
          (r) =>
            r.url().endsWith("/returns/" + returnId) &&
            r.request().method() === "PATCH",
        ),
        returnRow.getByRole("combobox").selectOption(status),
      ]);
      assert.equal(changed.status(), 200);
    }
    page.off("dialog", answer);
    await nav(4);
    await stock.getByText("19", { exact: true }).first().waitFor();
    await nav(0);
    await page
      .locator(".alert-row")
      .filter({ hasText: tr ? "durumu bilinmiyor" : "unknown statuses" })
      .click();
    await page
      .getByRole("button", { name: "LENS-DEMO-10", exact: true })
      .waitFor();
    assert.equal(await page.locator("tbody tr").count(), 1);
    await nav(6);
    const expected = new Intl.NumberFormat(tr ? "tr-TR" : "en-US", {
      style: "currency",
      currency: "TRY",
    }).format(1800.5);
    await page.getByText(expected, { exact: true }).waitFor();
    if (process.env.ORDERLENS_SCREENSHOTS) {
      await nav(0);
      await page.screenshot({
        path: path.join(
          process.env.ORDERLENS_SCREENSHOTS,
          "overview-" + lang + ".png",
        ),
      });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await nav(7);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      true,
    );
    assert.deepEqual(errors, []);
    console.log(
      lang.toUpperCase() +
        ": 10 pages, language persistence, preview, validation, import, repeat import, filtered download, saved notes, queue isolation, alert navigation, currency and mobile layout passed.",
    );
    await page.close();
  }
  for (const lang of ["en", "tr"]) await checkPractice(browser, origin, lang);
} finally {
  await browser?.close();
  if (server) await new Promise((resolve) => server.httpServer.close(resolve));
  if (backend.exitCode === null) {
    backend.stdin.end();
    await exit;
  }
  try {
    rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });
  } catch (e) {
    console.warn("Temporary directory cleanup:", e.message);
  }
}
