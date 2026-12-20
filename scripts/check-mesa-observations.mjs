// Manual cross-check only. The synthetic inputs come from the reviewed table.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { OFFICIAL_MESA_CALCULATOR } from "./generate-mesa-cac-reference.mjs";
import { MESA_OBSERVED_PERCENTILES } from "../src/data/mesaObservedPercentiles.js";

const source = OFFICIAL_MESA_CALCULATOR;
const records = [];
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  const base = new URL(".", source).href;
  await page.route("**/*", (route) =>
    route.request().url().startsWith(base) ? route.continue() : route.abort(),
  );
  for (const key of Object.keys(MESA_OBSERVED_PERCENTILES)) {
    const [race, sex, age, score] = key.split(":");
    if (records.length) await delay(2000);
    const form = await page.goto(source, { waitUntil: "domcontentloaded" });
    assert.equal(form.status(), 200);
    assert.equal(page.url(), source);
    await page.locator('[name="Age"]').fill(age);
    await page.locator('[name="gender"]').selectOption({ label: sex });
    await page.locator('[name="Race"]').selectOption({ label: race });
    await page.locator('[name="Score"]').fill(score);
    const [result] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "POST" && r.url() === source),
      page.locator('[name="Calculate"]').click(),
    ]);
    assert.equal(result.status(), 200);
    assert.match(await result.headerValue("content-type"), /^text\/html\b/);
    await page.locator("#Table1").waitFor();
    const fields = {};
    for (const id of ["Label11", "scoreLabel", "percLabel", "Table1"]) {
      fields[id] = await page.locator("#" + id).innerText();
    }
    records.push({ key, ...fields });
  }
} finally {
  await browser.close();
}

if (process.argv[2] === "--capture") {
  console.log(JSON.stringify({ source, capturedAt: new Date().toISOString(), records }, null, 2));
} else {
  const file = new URL("../tests/fixtures/mesa-observed-responses.json", import.meta.url);
  const saved = JSON.parse(await readFile(file, "utf8"));
  assert.equal(saved.source, source);
  assert.deepEqual(records, saved.records);
  console.log("MESA observed-score responses matched", records.length);
}
