import { test, expect } from "@playwright/test";
import { navigateToCalculator, prepareReportClipboard } from "../../../helpers/calculator-test-helper.js";

const results = page => page.getByRole("status", { name: "Calculator results" });
const rows = page => page.locator('[aria-label="Post-CRH Sample Table"] .grid.items-center');
async function basal(page, values = {}) {
  for (const [id, value] of Object.entries({ basalLeftACTH:"100", basalRightACTH:"50", basalPeriphACTH:"20", basalLeftPRL:"30", basalRightPRL:"30", basalPeriphPRL:"10", ...values })) {
    await page.locator("#" + id).fill(value);
  }
}
async function sample(page, values, index = 0) {
  const inputs = rows(page).nth(index).locator("input");
  for (const [i, value] of values.entries()) await inputs.nth(i).fill(value);
}
async function calculate(page) {
  await page.getByRole("button", { name:"Calculate", exact:true }).click();
}
async function printedPdfTextItems(page) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const report = await page.pdf({ format: "Letter" });
  await test.info().attach("IPSS sample report", { body: report, contentType: "application/pdf" });
  const data = new Uint8Array(report);
  const pdf = await getDocument({ data, verbosity: 0 }).promise;
  try {
    const items = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const sheet = await pdf.getPage(pageNumber);
      const { items: textItems } = await sheet.getTextContent();
      for (const item of textItems) {
        if (!item.str.trim()) continue;
        const [, , , , x, baseline] = item.transform;
        // Chromium can emit an exponent as three touching glyph runs. Only
        // rejoin adjacent runs on one baseline, never across a line or cell.
        const last = items.at(-1);
        if (last?.page === pageNumber && Math.abs(last.y - baseline) < 0.1) {
          const gap = x - (last.x + last.width);
          if (gap >= -0.5 && gap < item.height / 2) {
            last.str += (gap > 1 ? " " : "") + item.str;
            last.width = x + item.width - last.x;
            continue;
          }
        }
        items.push({
          page: pageNumber,
          str: item.str,
          x,
          y: baseline,
          width: item.width,
          height: item.height,
          pageWidth: sheet.view[2],
          pageHeight: sheet.view[3],
        });
      }
    }
    return items;
  } finally {
    await pdf.destroy();
  }
}
test.describe("IPSS reviewed sampling workflow", () => {
  test.beforeEach(async ({page}) => {
    await navigateToCalculator(page, "Inferior Petrosal Sinus Sampling (IPSS)");
  });
  test("basal-only calculation ignores the empty default stimulated row", async ({page}) => {
    await basal(page); await calculate(page);
    await expect(page).toHaveURL(/#\/ipss$/);
    await expect(results(page)).toContainText("5.00");
    await expect(results(page)).toContainText("2.50");
    await expect(results(page)).not.toContainText("Peak Time Point");
    await expect(results(page)).not.toContainText("95-97%");
    await expect(results(page)).not.toContainText("surgery indicated");
  });
  test("a typed comma cannot merge digits in basal or post-CRH measurements", async ({page}) => {
    await basal(page);
    await sample(page, ["3", "60", "30", "20"]);
    await calculate(page);
    await expect(results(page)).toContainText("5.00");
    for (const [field, valid] of [
      [page.locator("#basalLeftACTH"), "100"],
      [rows(page).first().locator("input").nth(1), "60"],
    ]) {
      await field.fill("");
      await field.pressSequentially("1,7");
      await expect(field).toHaveValue("1,7");
      await expect(results(page)).toHaveCount(0);
      await calculate(page);
      await expect(results(page)).toContainText("period");
      await expect(page.getByRole("button", {name: /Copy results|Print Results/})).toHaveCount(0);
      await field.fill(valid);
      await calculate(page);
      await expect(results(page)).toContainText("5.00");
    }
  });
  test("sample-entry help explains units and optional PRL without surgical-side claims", async ({page}) => {
    const table = page.getByLabel("Post-CRH Sample Table", {exact:true});
    await expect(table).toContainText("ACTH in pg/mL");
    await expect(table).toContainText("prolactin in ng/mL");
    await expect(table).toContainText("same units");
    await expect(table).not.toContainText("improve lateralization accuracy");
  });
  test("sample columns align with their headers and all seven values fit the print width", async ({page}) => {
    const table = page.getByLabel("Post-CRH Sample Table", {exact:true});
    const headers = table.locator(".grid.font-medium > div");
    const inputs = rows(page).first().locator("input");
    for (let i=0;i<7;i++) {
      const header = await headers.nth(i).boundingBox();
      const input = await inputs.nth(i).boundingBox();
      expect(Math.abs(header.x-input.x)).toBeLessThan(2);
    }
    await sample(page,["3","200","100","20","60","30","10"]);
    await page.setViewportSize({width:800,height:1000});
    await page.emulateMedia({media:"print"});
    const parent = await table.boundingBox();
    const printedValues = table.locator("[data-print-value]");
    for (let i=0;i<7;i++) {
      const printedValue = await printedValues.nth(i).boundingBox();
      expect(printedValue.x).toBeGreaterThanOrEqual(parent.x);
      expect(printedValue.x+printedValue.width).toBeLessThanOrEqual(parent.x+parent.width+1);
    }
  });
  test("long numeric strings remain complete and visible in print cells", async ({page}) => {
    const values = ["5", "6.000000000e1", "59.999999999999999", "20", "36", "18", "10"];
    await basal(page);
    await sample(page, values);
    await calculate(page);
    await expect(results(page)).toContainText("ACTH");
    await page.emulateMedia({media:"print"});
    const printedValues = page.locator('[aria-label="Post-CRH Sample Table"] [data-print-value]');
    await expect(printedValues).toHaveCount(values.length);
    for (const [index, value] of values.entries()) {
      await expect(printedValues.nth(index)).toBeVisible();
      await expect(printedValues.nth(index)).toHaveText(value);
    }
    await expect(page.locator('[aria-label="Post-CRH Sample Table"] input').first()).toBeHidden();

    const pdfItems = await printedPdfTextItems(page);
    const [left, right] = values.slice(1, 3).map((value) => {
      const matches = pdfItems.filter((item) => item.str.trim() === value);
      expect(matches, `One intact measurement in the Letter PDF: ${value}`).toHaveLength(1);
      const [item] = matches;
      expect(item.pageWidth).toBeCloseTo(612, 0);
      expect(item.pageHeight).toBeCloseTo(792, 0);
      expect(item.width).toBeGreaterThan(0);
      expect(item.x).toBeGreaterThanOrEqual(0);
      expect(item.x + item.width).toBeLessThanOrEqual(item.pageWidth);
      expect(item.y - item.height).toBeGreaterThanOrEqual(0);
      expect(item.y + item.height).toBeLessThanOrEqual(item.pageHeight);
      return item;
    });
    expect(left.page).toBe(right.page);
    expect(Math.abs(left.y - right.y)).toBeLessThan(1);
    expect(left.x + left.width).toBeLessThan(right.x);
    for (const [side, value] of [["Left", left], ["Right", right]]) {
      expect(pdfItems.some((item) =>
        item.page === value.page && item.str.replace(/\s/g, "") === `${side}IPSACTH(pg/mL)` &&
        Math.abs(item.x - value.x) < 1 && item.y > value.y,
      ), `Printed column for ${side} ACTH`).toBe(true);
    }
  });
  test("separate normalization methods retain their measured denominators in actual copy", async ({ page, browserName }) => {
    await basal(page);
    await sample(page, ["3","200","100","20","60","30","10"]);
    await calculate(page);
    await expect(results(page)).toContainText("3.3333");
    await expect(results(page)).toContainText("1.6667");
    await expect(results(page)).toContainText("LEFT IPS at +3");
    await expect(results(page)).not.toContainText("Strong lateralization");
    await prepareReportClipboard(page, browserName);
    await page.getByRole("button",{name:"Copy results",exact:true}).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain("Basal PRL-normalized");
    expect(copied).toContain("Concurrent PRL-normalized");
    expect(copied).toContain("3.3333");
    expect(copied).toContain("1.6667");
    expect(copied).toContain("does not prescribe treatment");
  });
  test("near-cutoff ratios agree with the interpretation on screen, in copy and in print", async ({page, browserName}) => {
    await basal(page, {
      basalLeftACTH:"49.9", basalRightACTH:"25", basalPeriphACTH:"25",
      basalLeftPRL:"44.9", basalRightPRL:"45", basalPeriphPRL:"25",
    });
    await sample(page, ["5", "74.9", "40", "25"]);
    await calculate(page);
    const check = text => {
      expect(text).toMatch(/Basal maximum 1\.996.*post-CRH peak 2\.996.*No central gradient/);
      expect(text).toContain("1.796 — Sampling caution");
      expect(text).toContain("1.80 — Supports adequate sampling");
      expect(text).not.toMatch(/2\.00 \(<2\)|3\.00 \(<3\)/);
    };
    check(await results(page).innerText());
    await prepareReportClipboard(page, browserName);
    await page.getByRole("button", {name:"Copy results", exact:true}).click();
    check(await page.evaluate(() => navigator.clipboard.readText()));
    await page.emulateMedia({media:"print"});
    check(await results(page).innerText());
  });
  test("absent prolactin preserves ACTH and reports unavailable normalization", async ({page}) => {
    await basal(page,{basalLeftPRL:"",basalRightPRL:"",basalPeriphPRL:""});
    await sample(page,["3","200","100","20"]);
    await calculate(page);
    await expect(results(page)).toContainText("10.00");
    await expect(results(page)).toContainText("Not available: required prolactin");
    await expect(results(page)).not.toContainText("NaN");
  });
  test("partial prolactin is rejected and recovery restores the methods", async ({page}) => {
    await basal(page);
    await sample(page,["3","200","100","20","60","","10"]);
    await calculate(page);
    await expect(results(page)).toContainText("row 1");
    await expect(results(page)).not.toContainText("Localization Pattern");
    await sample(page,["3","200","100","20","60","30","10"]);
    await calculate(page);
    await expect(results(page)).toContainText("1.6667");
  });
  test("a positive basal time withdraws the prior report and points to the stimulated table", async ({page}) => {
    await basal(page, { basalTime: "-3", basalLeftACTH: "50", basalRightACTH: "25" });
    await calculate(page);
    await expect(results(page)).toContainText("Central gradient criterion met");
    await page.locator("#basalTime").fill("+5");
    await expect(results(page)).toHaveCount(0);
    await calculate(page);
    await expect(results(page)).toContainText(/post-CRH sample table/i);
    await expect(page.getByRole("button", {name:"Copy results", exact:true})).toHaveCount(0);
    await expect(page.getByRole("button", {name:"Print Results"})).toHaveCount(0);

    await page.locator("#basalTime").fill("0");
    await page.locator("#basalLeftACTH").fill("25");
    await sample(page, ["5", "50", "25", "20"]);
    await calculate(page);
    await expect(results(page)).toContainText("post-CRH peak 2.50. No central gradient demonstrated");
  });
  test("invalid denominator clears the old result and copy action", async ({page}) => {
    await basal(page); await calculate(page);
    await page.locator("#basalPeriphACTH").fill("0");
    await expect(results(page)).toHaveCount(0);
    await calculate(page);
    await expect(results(page)).toContainText("finite positive");
    await expect(page.getByRole("button",{name:"Copy results",exact:true})).toHaveCount(0);
    await page.locator("#basalPeriphACTH").fill("20");
    await calculate(page);
    await expect(results(page)).toContainText("5.00");
  });
  test("low prolactin warns without suppressing ACTH results", async ({page}) => {
    await basal(page,{basalLeftPRL:"10",basalRightPRL:"10"});
    await calculate(page);
    await expect(results(page)).toContainText("Sampling caution");
    await expect(results(page)).toContainText("5.00");
    await expect(results(page)).not.toContainText("BOTH SIDES FAILED");
  });
  test("inclusive basal and stimulated boundaries use unrounded values", async ({page}) => {
    await basal(page,{basalLeftACTH:"40",basalRightACTH:"20",basalLeftPRL:"18",basalRightPRL:"18"});
    await calculate(page);
    await expect(results(page)).toContainText("Basal ratio ≥2");
    await expect(results(page)).toContainText("support adequate");
    await page.locator("#basalLeftACTH").fill("39.99");
    await sample(page,["3","60","20","20"]);
    await calculate(page);
    await expect(results(page)).toContainText("Peak post-CRH ratio ≥3");
  });
  test("negative basal-only pattern does not establish an ectopic source", async ({page}) => {
    await basal(page,{basalLeftACTH:"20",basalRightACTH:"20"});
    await calculate(page);
    await expect(results(page)).toContainText("basal-only result does not establish an ectopic source");
    await expect(results(page)).not.toContainText("ECTOPIC ACTH SYNDROME");
  });
  test("partial stimulated row cannot masquerade as an absent sample", async ({page}) => {
    await basal(page);
    await sample(page,["3","200"]);
    await calculate(page);
    await expect(results(page)).toContainText("row 1");
    await sample(page,["3","200","100","20"]);
    await calculate(page);
    await expect(results(page)).toContainText("10.00");
  });
  test("peak selection uses the unadjusted ratio across added rows", async ({page}) => {
    await basal(page);
    await sample(page,["3","100","80","20","10","10","10"]);
    await page.getByRole("button",{name:"Add Sample Time Point"}).click();
    await sample(page,["6","200","100","20","60","30","10"],1);
    await calculate(page);
    await expect(results(page)).toContainText("LEFT IPS at +6");
    await expect(results(page)).toContainText("1.6667");
    await rows(page).nth(1).getByRole("button",{name:"Remove"}).click();
    await expect(results(page)).toHaveCount(0);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first().getByRole("button",{name:"Remove"})).toBeDisabled();
  });
  test("tied peaks expose ambiguity instead of arbitrarily choosing a side", async ({page}) => {
    await basal(page);
    await sample(page,["3","200","200","20","60","30","10"]);
    await calculate(page);
    await expect(results(page)).toContainText("Tied dominant");
    await expect(results(page)).not.toContainText("Basal PRL-normalized peak ACTH ratio");
  });
  test("scope, references, keyboard and mobile print layout remain usable", async ({page}) => {
    await expect(page.getByTestId("calculator-info")).toContainText("Prolactin is optional");
    await page.getByRole("button",{name:/Show .* more references/}).click();
    await expect(page.locator('a[href="https://doi.org/10.1161/SVIN.125.002309"]')).toBeVisible();
    await expect(page.locator('a[href="https://doi.org/10.1210/jc.2011-2149"]')).toBeVisible();
    await basal(page);
    await page.locator("#basalLeftACTH").focus();
    await page.keyboard.press("Tab");
    await expect(page.locator("#basalRightACTH")).toBeFocused();
    await calculate(page);
    await page.setViewportSize({width:390,height:844});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.emulateMedia({media:"print"});
    await expect(results(page)).toBeVisible();
    await expect(results(page)).toContainText("Surgical Limitation");
    await expect(page.getByRole("button",{name:"Print Results",exact:true})).toBeHidden();
  });
});
