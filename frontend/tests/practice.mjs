import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync } from "node:fs";

const catalog = JSON.parse(
  readFileSync(
    new URL("../src/practiceScenarios.json", import.meta.url),
    "utf8",
  ),
);
const translations = JSON.parse(
  readFileSync(new URL("../src/locales/tr.json", import.meta.url), "utf8"),
);

async function checkGuide(page, guide, lang) {
  const tr = lang === "tr";
  const topic = guide.getByLabel(tr ? "Konu" : "Topic", { exact: true });
  const choice = guide.getByLabel(tr ? "Senaryo" : "Scenario", { exact: true });
  const search = guide.getByRole("searchbox");
  const all = catalog.flatMap((g) => g.scenarios);
  assert.equal(all.length, 100);
  assert.deepEqual(
    all.map((s) => s.id),
    Array.from({ length: 100 }, (_, i) => i + 1),
  );
  assert.equal(new Set(all.map((s) => s[lang].title)).size, 100);
  assert.equal(new Set(all.map((s) => s[lang].action)).size, 100);
  assert.equal(await topic.locator("option").count(), 10);
  const startingOrders = (
    await (
      await page.request.get(
        new URL("/api/practice/v1/orders?size=100", page.url()).href,
      )
    ).json()
  ).items;
  const references = new Set(startingOrders.map((o) => o.external_id));
  for (const group of catalog) {
    console.log(lang.toUpperCase() + " guide: " + group.en);
    await topic.selectOption(group.en);
    assert.equal(
      await choice.locator("option").count(),
      group.scenarios.length,
    );
    for (const scenario of group.scenarios) {
      await choice.selectOption(String(scenario.id));
      const detail = guide.locator(".scenario-detail");
      const copy = scenario[lang];
      for (const field of ["title", "action", "check"]) {
        assert.ok(
          copy[field].trim() &&
            (await detail.innerText()).includes(copy[field]),
        );
        assert.notEqual(scenario.en[field], scenario.tr[field]);
      }
      for (const ref of (copy.action + " " + copy.check).match(
        /\b(?:SAMPLE-\d{3}|LAB-[A-Z]+)\b/g,
      ) ?? []) {
        if (!["LAB-UNLISTED", "LAB-INVALID", "LAB-NEW"].includes(ref))
          assert.ok(references.has(ref), ref);
      }
      const isOrder = references.has(scenario.start);
      const target =
        tr && !isOrder ? translations[scenario.start] : scenario.start;
      assert.ok(target, scenario.start);
      await detail
        .getByRole("button", { name: target + " →", exact: true })
        .click();
      if (isOrder) {
        const drawer = page.locator(".drawer");
        await drawer
          .getByRole("heading", { name: scenario.start, exact: true })
          .waitFor();
        assert.ok(
          (await drawer.locator(".practice-hint").innerText()).includes(
            copy.check,
          ),
        );
        await drawer.locator(".drawer-head button").click();
      } else {
        await page
          .getByRole("heading", { name: target, exact: true, level: 1 })
          .waitFor();
        if (scenario.start !== "Overview") {
          assert.ok(
            (await page.locator(".practice-hint").innerText()).includes(
              copy.action,
            ),
          );
          await page
            .getByRole("navigation")
            .getByRole("button", {
              name: tr ? "Genel bakış" : "Overview",
              exact: true,
            })
            .click();
        }
        await guide.locator("summary").click();
      }
    }
  }
  await search.fill("099");
  assert.equal(await choice.inputValue(), "99");
  await search.fill("nothing-matches-987654");
  await guide.getByRole("status").waitFor();
  assert.equal(await choice.isDisabled(), true);
  await search.fill("");
  await topic.selectOption(catalog[0].en);
  await guide
    .getByRole("button", { name: tr ? "Sonraki" : "Next", exact: true })
    .click();
  assert.equal(await choice.inputValue(), "2");
  await guide
    .getByRole("button", { name: tr ? "Önceki" : "Previous", exact: true })
    .click();
  assert.equal(await choice.inputValue(), "1");
  console.log(
    lang.toUpperCase() +
      ": 100 distinct guided scenarios, all 100 launch destinations, expected results, search and topic navigation passed.",
  );
}

export async function checkPractice(browser, origin, lang) {
  const tr = lang === "tr";
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
  });
  try {
    const p = await context.newPage(),
      stock = await context.newPage();
    await p.bringToFront();
    const errors = [];
    for (const page of [p, stock]) {
      page.setDefaultTimeout(20000);
      page.on("pageerror", (err) => errors.push(err.message));
    }
    const btn = (page, name) => page.getByRole("button", { name, exact: true });
    const nav = (page, en, turkish) =>
      btn(page.getByRole("navigation"), tr ? turkish : en).click();
    const ledger = async (onHand, reserved, available) => {
      await stock.waitForFunction(
        (expected) => {
          const row = [...document.querySelectorAll("main table tr")].find(
            (r) => r.cells[0]?.textContent === "LAB-01",
          );
          return (
            row &&
            [3, 4, 5].every(
              (i, k) => row.cells[i].textContent === String(expected[k]),
            )
          );
        },
        [onHand, reserved, available],
      );
    };
    await p.goto(origin);
    await p.locator(".top-actions select").selectOption(lang);
    await p.locator(".workspace-switch").click();
    assert.equal(new URL(p.url()).searchParams.get("workspace"), "practice");
    const guide = p.locator(".practice-guide");
    await guide.locator("summary").click();
    await checkGuide(p, guide, lang);
    await stock.goto(p.url());
    await nav(stock, "Inventory", "Stok");
    await ledger(20, 0, 20);
    await btn(guide, "LAB-CHAIN →").click();
    const drawer = p.locator(".drawer");
    const reserve = tr ? "Stok ayır" : "Reserve stock";
    await btn(drawer, reserve).click();
    await ledger(20, 5, 15);
    for (const stage of ["PREPARING", "READY_TO_SHIP", "SHIPPED"]) {
      const [reply] = await Promise.all([
        p.waitForResponse(
          (r) =>
            r.url().endsWith("/fulfillment") &&
            r.request().method() === "PATCH",
        ),
        drawer
          .getByRole("button", { name: tr ? /^Sonraki aşama/ : /^Move to/ })
          .click(),
      ]);
      assert.equal((await reply.json()).fulfillment, stage);
    }
    await ledger(15, 0, 15);
    await drawer.getByLabel(tr ? "İade adedi" : "Returned quantity").fill("2");
    const [result] = await Promise.all([
      p.waitForResponse(
        (r) => r.url().endsWith("/returns") && r.request().method() === "POST",
      ),
      btn(drawer, tr ? "İade kaydet" : "Record return").click(),
    ]);
    assert.equal(result.status(), 201);
    const rid = (await result.json()).id;
    await drawer.locator(".drawer-head button").click();
    await nav(p, "Returns", "İadeler");
    const record = p.getByRole("row").filter({ hasText: "LAB-CHAIN" });
    p.on("dialog", (dialog) => dialog.accept());
    for (const stage of ["RECEIVED", "INSPECTED", "RESTOCKED"]) {
      const [reply] = await Promise.all([
        p.waitForResponse(
          (r) =>
            r.url().endsWith("/returns/" + rid) &&
            r.request().method() === "PATCH",
        ),
        record.getByRole("combobox").selectOption(stage),
      ]);
      assert.equal(reply.status(), 200);
    }
    await ledger(17, 0, 17);
    await nav(p, "Overview", "Genel bakış");
    await guide.locator("summary").click();
    await guide
      .getByLabel(tr ? "Senaryo" : "Scenario", { exact: true })
      .selectOption("4");
    await btn(guide, "LAB-SHORT →").click();
    await btn(drawer, reserve).click();
    await drawer
      .getByRole("alert")
      .getByText(/LAB-05/)
      .waitFor();
    await drawer.locator(".drawer-head button").click();
    await guide
      .getByLabel(tr ? "Senaryo" : "Scenario", { exact: true })
      .selectOption("2");
    await btn(guide, "LAB-CANCEL →").click();
    await drawer
      .getByRole("heading", { name: "LAB-CANCEL", exact: true })
      .waitFor();
    await btn(drawer, tr ? "Siparişi iptal et" : "Cancel order").click();
    await drawer
      .locator(".badge.neutral")
      .getByText(tr ? "İptal edildi" : "Cancelled", { exact: true })
      .waitFor();
    await drawer.locator(".drawer-head button").click();
    await nav(p, "Fulfillment", "Sipariş hazırlama");
    const preparation = p.locator(".preparation");
    await preparation.locator("summary").click();
    await preparation.getByLabel("LAB-PICK", { exact: true }).check();
    await preparation.locator(".print-sheet").waitFor();
    assert.equal(await preparation.locator("tbody tr").count(), 2);
    await preparation.locator(".print-sheet input").first().check();
    await p.emulateMedia({ media: "print" });
    assert.equal(await p.locator("nav").isVisible(), false);
    assert.equal(
      await preparation.locator(".print-sheet article").isVisible(),
      true,
    );
    await p.emulateMedia({ media: "screen" });
    await nav(p, "Orders", "Siparişler");
    for (const [width, scale] of [
      [1440, 1],
      [1024, 1.25],
      [820, 1],
      [390, 1],
    ]) {
      await p.setViewportSize({ width, height: 960 });
      await p.evaluate(
        (scale) => (document.documentElement.style.zoom = String(scale)),
        scale,
      );
      const problems = await p.evaluate(() => {
        const failures = [];
        const filters = [
          ...document.querySelectorAll(".order-toolbar label"),
        ].map((el) => el.getBoundingClientRect());
        for (const el of document.querySelectorAll(
          ".top-actions select,.order-toolbar select",
        )) {
          const s = getComputedStyle(el);
          if (
            el.clientHeight -
              parseFloat(s.paddingTop) -
              parseFloat(s.paddingBottom) +
              1 <
            parseFloat(s.lineHeight)
          )
            failures.push(el.outerHTML.slice(0, 100));
          const ctx = document.createElement("canvas").getContext("2d");
          ctx.font = s.fontSize + " " + s.fontFamily;
          const available =
            el.clientWidth -
            parseFloat(s.paddingLeft) -
            parseFloat(s.paddingRight) -
            12;
          for (const option of el.options) {
            const width = ctx.measureText(option.text).width;
            if (width > available + 1)
              failures.push(
                `"${option.text}" needs ${Math.ceil(width)}px, has ${Math.floor(available)}px`,
              );
          }
        }
        if (
          filters.some((a, i) =>
            filters
              .slice(i + 1)
              .some(
                (b) =>
                  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
                  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1,
              ),
          )
        )
          failures.push("overlapping filters");
        if (document.documentElement.scrollWidth > window.innerWidth + 1)
          failures.push("page overflow");
        return failures;
      });
      assert.deepEqual(
        problems,
        [],
        lang + " at " + width + "px and " + scale + " scale",
      );
      if (width === 1440 && process.env.ORDERLENS_SCREENSHOTS)
        await p.locator(".order-toolbar").screenshot({
          path: path.join(
            process.env.ORDERLENS_SCREENSHOTS,
            "orders-toolbar-" + lang + ".png",
          ),
        });
    }
    await p.setViewportSize({ width: 1440, height: 960 });
    await p.locator(".order-toolbar input").first().fill("no-matching-order");
    await p
      .getByText(
        tr
          ? "Bu filtrelere uyan sipariş bulunamadı."
          : "No orders match these filters.",
      )
      .waitFor();
    await btn(p, tr ? "Filtreleri temizle" : "Clear filters").click();
    await p.locator(".orders-panel tbody tr").first().waitFor();
    await nav(p, "Overview", "Genel bakış");
    await guide.locator("summary").click();
    await btn(
      guide,
      tr ? "Deneme verilerini sıfırla" : "Reset practice data",
    ).click();
    await ledger(20, 0, 20);
    assert.equal(
      (await (await p.request.get(origin + "/api/practice/v1/orders")).json())
        .total,
      100,
    );
    const card = stock
      .getByRole("row")
      .filter({
        has: stock.getByRole("cell", { name: "LAB-05", exact: true }),
      });
    await btn(card, tr ? "Ürünü arşivle" : "Archive item").click();
    await card.waitFor({ state: "detached" });
    await p.locator(".workspace-switch").click();
    await stock.waitForURL((url) => !url.searchParams.has("workspace"));
    await p.reload();
    assert.equal(await p.locator(".workspace-switch").count(), 0);
    await p.goto(origin + "/?workspace=practice");
    await p.waitForURL((url) => !url.searchParams.has("workspace"));
    assert.equal(
      (await (await p.request.get(origin + "/api/v1/orders")).json()).total,
      10,
    );
    await nav(p, "Settings", "Ayarlar");
    await p
      .getByRole("link", {
        name: tr ? "Deneme alanını yeniden aç" : "Reopen practice workspace",
      })
      .click();
    await nav(p, "Inventory", "Stok");
    await p.locator(".stock-view select").selectOption("archived");
    const archived = p
      .getByRole("row")
      .filter({ has: p.getByRole("cell", { name: "LAB-05", exact: true }) });
    await btn(archived, tr ? "Ürünü geri yükle" : "Restore item").click();
    await archived.waitFor({ state: "detached" });
    await p.locator(".stock-view select").selectOption("active");
    await archived.waitFor();
    assert.deepEqual(errors, []);
    console.log(
      lang.toUpperCase() +
        ": practice stock and return lifecycle, cross-tab balances, shortage, cancellation, picking sheet, reset isolation and four toolbar layouts passed.",
    );
  } catch (error) {
    console.error("Practice browser check failed in " + lang, error);
    throw error;
  } finally {
    await context.close();
  }
}
