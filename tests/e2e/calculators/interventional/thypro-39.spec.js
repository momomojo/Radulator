import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import {
  navigateToCalculator,
  verifyThemeConsistency,
  verifyMobileResponsive,
} from "../../../helpers/calculator-test-helper.js";

const results = (page) =>
  page.getByRole("status", { name: "Calculator results" });
const calculate = (page) =>
  page.getByRole("button", { name: "Calculate", exact: true }).click();
const record = (page) => page.locator("#assessment_mode-scores").check();
const compare = (page) => page.locator("#assessment_mode-compare").check();
const confirm = (page) => page.locator("#source_checked-yes").check();
const download = async (page) => {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: /Download ThyPRO39-/ }).click();
  return (await pending).path();
};

test.beforeEach(async ({ page }) => {
  await navigateToCalculator(page, "ThyPRO-39");
  await expect(page.getByTestId("calculator-title").first()).toContainText(
    "ThyPRO-39",
  );
});

test("makes the external scoring requirement clear before entry", async ({
  page,
}) => {
  await expect(page.getByText(/Exclude raw items/).first()).toBeVisible();
  await expect(page.getByTestId("calculator-info")).toContainText(
    "distinct conversions",
  );
  await expect(page.locator("#gs1-2")).toHaveCount(0);
  await expect(page.locator("#composite")).toHaveCount(0);
  await calculate(page);
  await expect(results(page)).toContainText("Select a reporting mode");
});

test("cites the short form, scoring appendix and change study", async ({
  page,
}) => {
  for (const expected of [
    "10.1089/thy.2015.0209",
    "NCT04124705/SAP_001.pdf#page=48",
    "10.1530/EC-21-0026",
  ]) {
    await expect(
      page.locator('a[href*="' + expected + '"]').first(),
    ).toHaveAttribute(
      "href",
      "https://" +
        (expected.startsWith("10.")
          ? "doi.org/"
          : "cdn.clinicaltrials.gov/large-docs/05/") +
        expected,
    );
  }
});

test("one report has exactly 14 optional scores, including separate overall and composite", async ({
  page,
}) => {
  await record(page);
  await expect(page.locator("input[inputmode=decimal]")).toHaveCount(14);
  await expect(page.locator("#goiter")).toHaveAttribute("inputmode", "decimal");
  await page.locator("#overall").fill("25");
  await page.locator("#goiter").fill("37");
  await page.locator("#tiredness").fill("50");
  await calculate(page);
  for (const text of ["Overall QoL", "25 / 100", "37 / 100", "50 / 100"])
    await expect(results(page)).toContainText(text);
  await expect(results(page)).not.toContainText("Composite Score");
});

test("preserves typed partial or malformed values and never leaves stale output or exports", async ({
  page,
}) => {
  await record(page);
  const input = page.locator("#goiter");
  await input.fill("37");
  await calculate(page);
  await expect(results(page)).toContainText("37 / 100");

  for (const typed of ["-", "1e", "5,5", "2/4", "37%", "12mg", "−4"]) {
    await input.fill("");
    await input.pressSequentially(typed);
    await expect(input).toHaveValue(typed);
    await expect(results(page)).toHaveCount(0);
    await calculate(page);
    await expect(results(page)).toContainText("Check Goiter Symptoms");
    await expect(results(page)).not.toContainText("55 / 100");
    await expect(results(page).getByText("Download CSV")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /Copy results|Results copied/i }),
    ).toHaveCount(0);
  }
});

for (const value of ["0", "25", "25.01", "50", "50.01", "75", "75.01", "100"]) {
  test(
    "preserves reported composite " + value + " without a severity band",
    async ({ page }) => {
      await record(page);
      await page.locator("#composite").fill(value);
      await calculate(page);
      await expect(results(page)).toContainText(value + " / 100");
      await expect(results(page)).not.toContainText(
        /\b(low|moderate|high|severe)\b/i,
      );
    },
  );
}

for (const value of ["", "-1", "101", "1.00001"]) {
  test(
    "rejects empty or invalid score [" + value + "] without download",
    async ({ page }) => {
      await record(page);
      await page.locator("#goiter").fill(value);
      await calculate(page);
      await expect(results(page)).toContainText(
        /Enter at least one|Check Goiter Symptoms/,
      );
      await expect(results(page).getByText("Download CSV")).toHaveCount(0);
    },
  );
}

test("blocks mismatched reports even when both scores are present", async ({
  page,
}) => {
  await compare(page);
  await page.locator("#b_goiter").fill("50");
  await page.locator("#f_goiter").fill("30");
  await page.locator("#source_checked-no").check();
  await calculate(page);
  await expect(results(page)).toContainText("Verify that both reports");
  await expect(results(page)).not.toContainText("-20 points");
});

test("requires fresh confirmation after score and mode changes", async ({
  page,
}) => {
  await compare(page);
  await page.locator("#b_goiter").fill("50");
  await page.locator("#f_goiter").fill("44");
  await confirm(page);
  await calculate(page);
  await expect(results(page)).toContainText("-6 points");

  await page.locator("#b_goiter").fill("49");
  await expect(page.locator("#source_checked-yes")).not.toBeChecked();
  await expect(results(page)).toHaveCount(0);
  await calculate(page);
  await expect(results(page)).toContainText("Verify that both reports");
  await expect(results(page).getByText("Download CSV")).toHaveCount(0);

  await page.locator("#f_goiter").fill("43");
  await confirm(page);
  await calculate(page);
  await expect(results(page)).toContainText("-6 points");

  await record(page);
  await compare(page);
  await expect(page.locator("#source_checked-yes")).not.toBeChecked();
  await calculate(page);
  await expect(results(page)).toContainText("Verify that both reports");
  await expect(results(page).getByText("Download CSV")).toHaveCount(0);
});

test("ignores an import that finishes after scores are edited", async ({
  page,
}) => {
  await compare(page);
  await page.evaluate(() => {
    const read = File.prototype.text;
    File.prototype.text = async function () {
      if (this.name === "slow.csv") {
        await new Promise((resolve) => {
          window.__releaseThyproImport = resolve;
        });
      }
      return read.call(this);
    };
  });
  const header =
    "ThyPRO39_scores_v1,composite,goiter,hyperthyroid,hypothyroid,eye,tiredness,cognition,anxiety,depressivity,emotional,social,daily,cosmetic,overall";
  const row = ["single", "0", "12", ...Array(12).fill("")].join(",");
  await page.locator("#import_baseline").setInputFiles({
    name: "slow.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(header + "\n" + row),
  });
  await page.waitForFunction(() => typeof window.__releaseThyproImport === "function");

  await page.locator("#b_goiter").fill("90");
  await page.locator("#f_goiter").fill("74");
  await confirm(page);
  await calculate(page);
  await expect(results(page)).toContainText("-16 points");

  await page.evaluate(() => window.__releaseThyproImport());
  await expect(page.locator("#import_baseline-import-status")).toContainText(
    "Import canceled",
  );
  await expect(page.locator("#b_goiter")).toHaveValue("90");
  await expect(page.locator("#f_goiter")).toHaveValue("74");
  await expect(page.locator("#source_checked-yes")).toBeChecked();
  await expect(results(page)).toContainText("-16 points");
});

test("a partial pair invalidates the entire comparison", async ({ page }) => {
  await compare(page);
  await page.locator("#b_composite").fill("33");
  await page.locator("#f_composite").fill("22");
  await page.locator("#f_tiredness").fill("0");
  await confirm(page);
  await calculate(page);
  await expect(results(page)).toContainText("Enter both scores for Tiredness");
  await expect(results(page)).not.toContainText("-11 points");
});

for (const [followup, expected] of [
  ["0", "-50"],
  ["44", "-6"],
  ["50", "0"],
  ["56", "+6"],
  ["100", "+50"],
]) {
  test(
    "paired reports show signed change " +
      expected +
      " without individual response classification",
    async ({ page }) => {
      await compare(page);
      await page.locator("#b_composite").fill("50");
      await page.locator("#f_composite").fill(followup);
      await confirm(page);
      await calculate(page);
      await expect(results(page)).toContainText(
        "50 → " + followup + " (" + expected + " points)",
      );
      await expect(results(page)).toContainText("Follow-up minus baseline");
      await expect(results(page)).not.toContainText(
        /improved|worsened|stable|meaningful change/i,
      );
    },
  );
}

test("switching modes and editing numbers invalidate prior output and isolate hidden values", async ({
  page,
}) => {
  await record(page);
  await page.locator("#composite").fill("90");
  await calculate(page);
  await expect(results(page)).toContainText("90 / 100");
  await compare(page);
  await expect(results(page)).toHaveCount(0);
  await page.locator("#b_goiter").fill("37");
  await page.locator("#f_goiter").fill("15");
  await confirm(page);
  await calculate(page);
  await expect(results(page)).toContainText("-22 points");
  await expect(results(page)).not.toContainText("Composite Score");
  await page.locator("#f_goiter").fill("25");
  await expect(results(page)).toHaveCount(0);
  await confirm(page);
  await calculate(page);
  await expect(results(page)).toContainText("-12 points");
  await record(page);
  await calculate(page);
  await expect(results(page)).not.toContainText("Goiter Symptoms");
});

test("single-report CSV round trip clears unmatched prior scores and requires rechecking", async ({
  page,
}) => {
  await record(page);
  await page.locator("#goiter").fill("0");
  await page.locator("#composite").fill("37.1234");
  await calculate(page);
  const report = await download(page);
  await compare(page);
  await page.locator("#b_anxiety").fill("21");
  await page.locator("#f_composite").fill("11");
  await confirm(page);
  await page
    .locator("#import_baseline")
    .setInputFiles({
      name: "report.csv",
      mimeType: "text/csv",
      buffer: await readFile(report),
    });
  await expect(page.locator("#import_baseline-import-status")).toContainText(
    "Baseline scores loaded",
  );
  await expect(page.locator("#source_checked-yes")).not.toBeChecked();
  await expect(page.locator("#b_composite")).toHaveValue("37.1234");
  await expect(page.locator("#b_goiter")).toHaveValue("0");
  await expect(page.locator("#b_anxiety")).toHaveValue("");
  await expect(page.locator("#f_composite")).toHaveValue("");
  await page.locator("#f_composite").fill("40.1234");
  await page.locator("#f_goiter").fill("37");
  await confirm(page);
  await calculate(page);
  const comparison = await readFile(await download(page), "utf8");
  expect(comparison).toContain("Composite Score,37.1234,40.1234,3");
  expect(comparison).toContain("Goiter Symptoms,0,37,37");
});

test("invalid legacy CSV clears old results and confirmation without replacing entered scores", async ({
  page,
}) => {
  await compare(page);
  await page.locator("#b_goiter").fill("43");
  await page.locator("#f_goiter").fill("30");
  await confirm(page);
  await calculate(page);
  await expect(results(page)).toContainText("-13 points");
  await page
    .locator("#import_baseline")
    .setInputFiles({
      name: "legacy.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("Date,Mode,gs1,gs2,gs3\n2026-12-17,Single,2,2,2"),
    });
  await expect(page.locator("#import_baseline-import-status")).toContainText(
    "Import failed",
  );
  await expect(page.locator("#b_goiter")).toHaveValue("43");
  await expect(page.locator("#source_checked-yes")).not.toBeChecked();
  await expect(results(page)).toHaveCount(0);
  await calculate(page);
  await expect(results(page)).toContainText("Verify that both reports");
});

test("preserves theme and mobile layout for paired entry", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await compare(page);
  await expect(page.locator("#f_overall")).toBeVisible();
  await verifyThemeConsistency(page);
  await verifyMobileResponsive(page);
});
