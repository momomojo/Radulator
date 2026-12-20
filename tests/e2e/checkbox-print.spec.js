import { test, expect } from "@playwright/test";
import { navigateToCalculator } from "../helpers/calculator-test-helper.js";

const label = (page, id) => page.locator(`label[for="${id}"]`);
const state = (page, id) => page.locator(`[data-checkbox-id="${id}"]`);
const compact = (text) => text.replace(/\s+/g, "");

// Keep page boundaries: a label on page one and a state on page two are not a pair.
async function printedPages(page) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = new Uint8Array(await page.pdf({ format: "Letter" }));
  const pdf = await getDocument({ data, verbosity: 0 }).promise;
  try {
    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const sheet = await pdf.getPage(n);
      const { items } = await sheet.getTextContent();
      pages.push(compact(items.map((item) => item.str).join("")));
    }
    return pages.join("\n");
  } finally {
    await pdf.destroy();
  }
}

async function checkPrint(page, browserName, expected, absent = []) {
  const pairs = [];
  for (const [id, selected] of Object.entries(expected)) {
    await expect(page.locator(`#${id}`)).toHaveAttribute("aria-checked", String(selected));
    await expect(state(page, id)).toBeHidden();
  }
  await page.emulateMedia({ media: "print" });
  for (const [id, selected] of Object.entries(expected)) {
    const status = selected ? "Selected" : "Not selected";
    await expect(page.locator(`#${id}`)).toBeHidden();
    await expect(label(page, id)).toBeVisible();
    await expect(state(page, id)).toBeVisible();
    await expect(state(page, id)).toHaveText(status);
    const question = await label(page, id).innerText();
    expect(question.trim()).not.toBe("");
    pairs.push(compact(question + status));
  }
  for (const id of absent) {
    await expect(label(page, id)).toHaveCount(0);
    await expect(state(page, id)).toHaveCount(0);
  }
  if (browserName === "chromium") {
    const pages = await printedPages(page);
    for (const pair of pairs) expect(pages).toContain(pair);
  }
  await page.emulateMedia({ media: "screen" });
}

test("AAST prints each label and state through selection, reversal and organ changes", async ({
  page,
  browserName,
}) => {
  await navigateToCalculator(page, "AAST Trauma Grading");
  await expect(label(page, "multiple_injuries")).toHaveCount(0);
  await expect(state(page, "multiple_injuries")).toHaveCount(0);
  await label(page, "organ-liver").click();
  await label(page, "liver_major_vein").click();
  const checkLiver = (selected) =>
    checkPrint(page, browserName, {
      liver_major_vein: true,
      multiple_injuries: selected,
    });
  await checkLiver(false);
  await label(page, "multiple_injuries").click();
  await checkLiver(true);
  await label(page, "multiple_injuries").click();
  await checkLiver(false);
  await label(page, "organ-kidney").click();
  await label(page, "kidney_ois_version-2018").click();
  await checkPrint(page, browserName, { kidney_2018_bilateral: false }, [
    "multiple_injuries",
    "liver_major_vein",
  ]);
});

test("LI-RADS prints tumor-in-vein status only while the switch is shown", async ({
  page,
  browserName,
}) => {
  await navigateToCalculator(page, "LI-RADS v2018");
  await label(page, "high_risk_population").click();
  await label(page, "study_adequate-adequate").click();
  await label(page, "observation_context-untreated_unproven").click();
  await label(page, "benign_status-definitely_benign").click();
  await checkPrint(page, browserName, { tumor_in_vein: false });
  await label(page, "tumor_in_vein").click();
  await checkPrint(page, browserName, { tumor_in_vein: true });
  await label(page, "high_risk_population").click();
  await checkPrint(page, browserName, { high_risk_population: false }, ["tumor_in_vein"]);
});
