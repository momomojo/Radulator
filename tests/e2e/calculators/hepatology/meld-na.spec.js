/**
 * E2E Tests for MELD-Na Calculator
 * Model for End-Stage Liver Disease with Sodium
 *
 * Test Coverage:
 * - Basic MELD score calculation
 * - MELD-Na score calculation (when MELD > 11)
 * - Explicit dialysis answers (Cr = 3.0 for current and 4.0 for legacy)
 * - Lower bounds (Cr, Bili, INR >= 1.0)
 * - Upper bounds (Cr <= 4.0, MELD/MELD-Na 6-40)
 * - Sodium adjustments (Na 125-137 for MELD-Na)
 * - Historical mortality cohort and transplant guidance limits
 * - Input validation
 * - Edge cases
 */

import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import {
  navigateToCalculator,
  selectRadio,
} from "../../../helpers/calculator-test-helper.js";

// The results render in a region with role="status" / aria-label="Calculator results".
// Each key/value is rendered in separate elements (the primary "MELD Score" puts its value
// in a `div.text-2xl`; secondary rows put the value in a sibling span). The concatenated
// text content can be ambiguous, so read each score from its own element.
const resultsRegion = (page) =>
  page.getByRole("status", { name: "Calculator results" });

// MELD Score is the primary result: a block containing a span "MELD Score:&nbsp;"
// and the numeric value in a separate `div.text-2xl`.
function meldScoreBlock(page) {
  return resultsRegion(page)
    .locator("div", {
      has: page.locator("span", { hasText: /^MELD Score:/ }),
    })
    .first();
}

async function getMeldScore(page) {
  const val = await meldScoreBlock(page).locator("div.text-2xl").textContent();
  return parseInt(val.trim(), 10);
}

// MELD-Na Score is a secondary row: a flex div with a label span and a value span.
function meldNaScoreRow(page) {
  return resultsRegion(page).locator("div.flex", {
    has: page.locator("span", { hasText: /^MELD-Na Score:/ }),
  });
}

async function getMeldNaScore(page) {
  const val = await meldNaScoreRow(page).locator("span").nth(1).textContent();
  return parseInt(val.trim(), 10);
}

function meld3ScoreBlock(page) {
  return resultsRegion(page)
    .locator("div", {
      has: page.locator("span", { hasText: /^MELD 3\.0 Score:/ }),
    })
    .first();
}

async function getMeld3Score(page) {
  const val = await meld3ScoreBlock(page).locator("div.text-2xl").textContent();
  return parseInt(val.trim(), 10);
}

async function selectLegacyMeldNa(page) {
  await selectRadio(page, "Scoring model", "Temporary legacy MELD-Na");
}

async function selectCurrentMeld3(page) {
  await selectRadio(page, "Scoring model", "MELD 3.0 current allocation score");
}

async function selectDialysis(page, value) {
  await page.locator(`input[name="dialysis"][value="${value}"]`).check();
}

async function fillMeld3Inputs(
  page,
  {
    currentAge,
    age = "45",
    sex = "male",
    creatinine,
    bilirubin,
    inr,
    sodium,
    albumin,
  },
) {
  await page.fill('input[id="currentAge"]', String(currentAge ?? age));
  await page.fill('input[id="ageAtRegistration"]', String(age));
  if (Number.parseFloat(age) >= 18) {
    await expect(
      page.locator('label:has-text("Sex for Adult MELD 3.0 Calculation")'),
    ).toBeVisible();
    await selectRadio(
      page,
      "Sex for Adult MELD 3.0 Calculation",
      sex === "female" ? "Female" : "Male",
    );
  }
  await page.fill('input[id="creatinine"]', String(creatinine));
  await page.fill('input[id="bilirubin"]', String(bilirubin));
  await page.fill('input[id="inr"]', String(inr));
  await page.fill('input[id="sodium"]', String(sodium));
  await page.fill('input[id="albumin"]', String(albumin));
}

test.describe("MELD-Na Calculator", () => {
  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, "MELD-Na Score");
    await expect(page.getByTestId('calculator-title').first()).toContainText("MELD-Na Score");
    await selectLegacyMeldNa(page);
    await page.fill('input[id="currentAge"]', "45");
    await selectDialysis(page, "no");
  });

  test.describe("Visual and UI Tests", () => {
    test("should display calculator with proper layout", async ({ page }) => {
      // Check header
      await expect(page.getByTestId('calculator-title').first()).toContainText("MELD-Na Score");

      // Check info section
      await expect(
        page.locator("text=MELD 3.0 is the current OPTN"),
      ).toBeVisible();
      await expect(
        page.locator("text=Temporary legacy option"),
      ).toBeVisible();
      await expect(
        page.locator("text=Both options require current age ≥12"),
      ).toBeVisible();

      // Check all input fields are present
      await expect(page.locator('label:has-text("Scoring model")')).toBeVisible();
      await expect(page.locator('label[for="currentAge"]')).toBeVisible();
      await expect(page.locator('label[for="creatinine"]')).toBeVisible();
      await expect(
        page.locator('label:has-text("Total Bilirubin")'),
      ).toBeVisible();
      await expect(page.locator('label:has-text("INR")').first()).toBeVisible();
      await expect(page.locator('label:has-text("Sodium")')).toBeVisible();
      await expect(
        page.locator(
          'label:has-text("two or more dialysis treatments or 24 hours of continuous veno-venous hemodialysis (CVVHD) in the 7 days before the serum creatinine test")',
        ),
      ).toBeVisible();

      // Check Calculate button
      await expect(page.getByRole('button', { name: 'Calculate' })).toBeVisible();

      // Check References section (heading, not the "Show more" button)
      await expect(
        page.getByRole("heading", { name: "References" }),
      ).toBeVisible();
    });

    test("should show subLabels with units and ranges", async ({ page }) => {
      await expect(page.locator('label[for="creatinine"]')).toContainText(
        "mg/dL (0.01-40)",
      );
      await expect(page.locator('label[for="bilirubin"]')).toContainText(
        "mg/dL (0-99)",
      );
      await expect(page.locator('label[for="inr"]')).toContainText("0.5-99");
      await expect(page.locator('label[for="sodium"]')).toContainText(
        "mEq/L (100-200)",
      );
    });

    for (const legacy of [false, true]) {
      test(`${legacy ? "Legacy" : "Current"} model holds a complete case until dialysis is answered`, async ({ page }) => {
        await page.reload();
        await fillMeld3Inputs(page, {
          creatinine: "1", bilirubin: "1", inr: "1", sodium: "137", albumin: "3.5",
        });
        if (legacy) await selectLegacyMeldNa(page);
        await expect(page.locator('input[name="dialysis"]:checked')).toHaveCount(0);
        const calculate = page.getByRole("button", { name: "Calculate", exact: true });
        await calculate.click();
        await expect(resultsRegion(page)).toContainText("select Yes or No for the dialysis criterion");
        await expect(resultsRegion(page)).not.toContainText("Score:");
        await expect(page.getByRole("button", { name: /Copy results|Print Results/i })).toHaveCount(0);

        const score = legacy ? getMeldNaScore : getMeld3Score;
        await selectDialysis(page, "no");
        await calculate.click();
        expect(await score(page)).toBe(6);
        await selectDialysis(page, "yes");
        await expect(resultsRegion(page)).toBeHidden();
        await calculate.click();
        expect(await score(page)).toBe(legacy ? 20 : 18);
        await expect(resultsRegion(page)).toContainText("7 days before the serum creatinine test");
      });
    }
  });

  test.describe("MELD 3.0 Current Model", () => {
    test("should default to MELD 3.0 when no model is selected", async ({
      page,
    }) => {
      await page.reload();
      await selectDialysis(page, "no");
      await expect(page.getByTestId('calculator-title').first()).toContainText("MELD-Na Score");
      await fillMeld3Inputs(page, {
        age: "45",
        sex: "male",
        creatinine: "0.8",
        bilirubin: "0.8",
        inr: "1.0",
        sodium: "140",
        albumin: "4.0",
      });

      await page.click('button:has-text("Calculate")');

      expect(await getMeld3Score(page)).toBe(6);
      await expect(page.locator("text=MELD 3.0 Score:")).toBeVisible();
      await expect(page.locator("text=Calculation Path:")).toBeVisible();
    });

    test("verifier example 1: normal low-score male should be MELD 3.0 6", async ({
      page,
    }) => {
      await selectCurrentMeld3(page);
      await fillMeld3Inputs(page, {
        age: "45",
        sex: "male",
        creatinine: "0.8",
        bilirubin: "0.8",
        inr: "1.0",
        sodium: "140",
        albumin: "4.0",
      });

      await page.click('button:has-text("Calculate")');

      expect(await getMeld3Score(page)).toBe(6);
    });

    test("verifier example 2: adult female sex term rounds to 13 and same labs male to 12", async ({
      page,
    }) => {
      await selectCurrentMeld3(page);
      await fillMeld3Inputs(page, {
        age: "45",
        sex: "female",
        creatinine: "1.0",
        bilirubin: "1.5",
        inr: "1.2",
        sodium: "135",
        albumin: "3.0",
      });

      await page.click('button:has-text("Calculate")');
      expect(await getMeld3Score(page)).toBe(13);
      await expect(
        page.locator("text=Adult female MELD 3.0 sex term applied"),
      ).toBeVisible();

      await selectRadio(
        page,
        "Sex for Adult MELD 3.0 Calculation",
        "Male",
      );
      await page.click('button:has-text("Calculate")');
      expect(await getMeld3Score(page)).toBe(12);
    });

    test("shows the official OPTN adult-sex selection guidance", async ({
      page,
    }) => {
      await selectCurrentMeld3(page);
      await page.fill('input[id="currentAge"]', "45");
      await page.fill('input[id="ageAtRegistration"]', "45");

      const help = page.getByRole("button", {
        name: "Help for Sex for Adult MELD 3.0 Calculation",
      });
      await expect(help).toBeVisible();
      await expect(help).toHaveAttribute(
        "title",
        /in consultation with the candidate/i,
      );
      await expect(help).toHaveAttribute(
        "title",
        /gender affirming hormone therapy/i,
      );
    });

    test("does not impose an unsupported upper-age eligibility limit and uses neutral numeric strata", async ({
      page,
    }) => {
      await selectCurrentMeld3(page);
      await fillMeld3Inputs(page, {
        currentAge: "121",
        age: "121",
        sex: "male",
        creatinine: "1.0",
        bilirubin: "1.5",
        inr: "1.2",
        sodium: "135",
        albumin: "3.0",
      });

      await page.click('button:has-text("Calculate")');

      await expect(resultsRegion(page)).not.toContainText("Error");
      expect(await getMeld3Score(page)).toBe(12);
      await expect(resultsRegion(page)).toContainText(
        "MELD 3.0 numeric stratum 10-19",
      );
      await expect(resultsRegion(page)).not.toContainText(
        "Intermediate MELD 3.0 range",
      );
    });

    test("verifier example 3: hypoalbuminemia case should be MELD 3.0 16", async ({
      page,
    }) => {
      await selectCurrentMeld3(page);
      await fillMeld3Inputs(page, {
        age: "45",
        sex: "male",
        creatinine: "1.0",
        bilirubin: "2.0",
        inr: "1.5",
        sodium: "137",
        albumin: "1.8",
      });

      await page.click('button:has-text("Calculate")');

      expect(await getMeld3Score(page)).toBe(16);
    });

    test("verifier example 4: high-score female/hyponatremia rounds to 38 and same labs male to 36", async ({
      page,
    }) => {
      await selectCurrentMeld3(page);
      await fillMeld3Inputs(page, {
        age: "45",
        sex: "female",
        creatinine: "2.5",
        bilirubin: "10.0",
        inr: "2.2",
        sodium: "128",
        albumin: "2.8",
      });

      await page.click('button:has-text("Calculate")');
      expect(await getMeld3Score(page)).toBe(38);

      await selectRadio(
        page,
        "Sex for Adult MELD 3.0 Calculation",
        "Male",
      );
      await page.click('button:has-text("Calculate")');
      expect(await getMeld3Score(page)).toBe(36);
    });

    test("verifier example 5: dialysis/creatinine cap case should be MELD 3.0 25", async ({
      page,
    }) => {
      await selectCurrentMeld3(page);
      await fillMeld3Inputs(page, {
        age: "45",
        sex: "male",
        creatinine: "5.0",
        bilirubin: "2.0",
        inr: "1.5",
        sodium: "137",
        albumin: "3.5",
      });
      await selectDialysis(page, "yes");

      await page.click('button:has-text("Calculate")');

      expect(await getMeld3Score(page)).toBe(25);
      await expect(
        page.locator("text=Creatinine set to 3.0 mg/dL for MELD 3.0"),
      ).toBeVisible();
    });

    test("accepts the official OPTN laboratory input domain before applying MELD 3.0 bounds", async ({
      page,
    }) => {
      await selectCurrentMeld3(page);
      await fillMeld3Inputs(page, {
        age: "45",
        sex: "male",
        creatinine: "20",
        bilirubin: "0",
        inr: "0.5",
        sodium: "105",
        albumin: "9.9",
      });

      await page.click('button:has-text("Calculate")');

      await expect(resultsRegion(page)).not.toContainText("Error");
      await expect(resultsRegion(page)).toContainText(
        "Creatinine capped at 3.0 mg/dL for MELD 3.0",
      );
      await expect(resultsRegion(page)).toContainText(
        "Bilirubin set to lower bound of 1.0 mg/dL",
      );
      await expect(resultsRegion(page)).toContainText(
        "INR set to lower bound of 1.0",
      );
      await expect(resultsRegion(page)).toContainText(
        "Sodium set to lower bound of 125 mEq/L for MELD 3.0 calculation",
      );
      await expect(resultsRegion(page)).toContainText(
        "Albumin set to upper bound of 3.5 g/dL",
      );
    });

    test("should use registered-before-18 MELD 3.0 +7.33 path", async ({
      page,
    }) => {
      await selectCurrentMeld3(page);
      await fillMeld3Inputs(page, {
        age: "16",
        creatinine: "1.0",
        bilirubin: "1.5",
        inr: "1.2",
        sodium: "135",
        albumin: "3.0",
      });

      await page.click('button:has-text("Calculate")');

      expect(await getMeld3Score(page)).toBe(13);
      await expect(
        resultsRegion(page).getByText(
          "Registered before age 18; candidate currently age ≥12",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(
        page.getByText(
          "Registered-before-18 path used: MELD 3.0 applies +7.33 constant for all sexes",
        ),
      ).toBeVisible();
      await expect(
        page.locator('label:has-text("Sex for Adult MELD 3.0 Calculation")'),
      ).not.toBeVisible();
    });

    test("uses the registered-before-18 path after a candidate ages into MELD", async ({
      page,
    }) => {
      await selectCurrentMeld3(page);
      await fillMeld3Inputs(page, {
        currentAge: "12",
        age: "8",
        creatinine: "1.0",
        bilirubin: "1.5",
        inr: "1.2",
        sodium: "135",
        albumin: "3.0",
      });

      await page.click('button:has-text("Calculate")');

      expect(await getMeld3Score(page)).toBe(13);
      await expect(
        resultsRegion(page).getByText(
          "Registered before age 18; candidate currently age ≥12",
          { exact: true },
        ),
      ).toBeVisible();
    });

    test("keeps an under-12 candidate ineligible after switching to legacy, then accepts age 12", async ({
      page,
    }) => {
      await selectCurrentMeld3(page);
      await fillMeld3Inputs(page, {
        currentAge: "11",
        age: "8",
        creatinine: "1.0",
        bilirubin: "1.0",
        inr: "1.0",
        sodium: "137",
        albumin: "3.5",
      });

      await page.click('button:has-text("Calculate")');
      await expect(resultsRegion(page)).toContainText(
        "currently at least 12 years old",
      );

      await selectLegacyMeldNa(page);
      await expect(page.locator('input[id="currentAge"]')).toBeVisible();
      await page.click('button:has-text("Calculate")');
      await expect(resultsRegion(page)).toContainText(
        "currently at least 12 years old",
      );

      await page.fill('input[id="currentAge"]', "12");
      await page.click('button:has-text("Calculate")');
      expect(await getMeldNaScore(page)).toBe(6);
      await expect(resultsRegion(page)).toContainText(
        "Candidate currently age ≥12",
      );
    });
  });

  test.describe("Basic MELD Score Calculations", () => {
    for (const [cr, bili, inr, sodium, meld, meldNa] of [
      [0.8, 0.9, 1, 140, 6, 6],
      [1.5, 2.5, 1.5, 135, 18, 19],
      [2, 4, 1.8, 138, 25, 25],
      [3.5, 15, 2.5, 128, 39, 39],
      [4, 30, 4, 125, 40, 40],
      [1, 1, 1.65, 137, 12, 12],
      [1, 1, 1.65, 125, 12, 23],
    ]) {
      test(`MELD ${meld} and MELD-Na ${meldNa} without assigning historical mortality rates`, async ({ page }) => {
        await page.fill("#creatinine", String(cr));
        await page.fill("#bilirubin", String(bili));
        await page.fill("#inr", String(inr));
        await page.fill("#sodium", String(sodium));
        await page.click('button:has-text("Calculate")');

        expect(await getMeldScore(page)).toBe(meld);
        expect(await getMeldNaScore(page)).toBe(meldNa);
        await expect(resultsRegion(page)).toContainText(/Wiesner.*original MELD.*waiting-list cohort/);
        await expect(resultsRegion(page)).not.toContainText(/%|Risk Category|3-Month Mortality/);
      });
    }
  });

  test.describe("MELD-Na Sodium Correction", () => {
    test("should apply sodium correction when MELD > 11", async ({ page }) => {
      await page.fill('input[id="creatinine"]', "2.0");
      await page.fill('input[id="bilirubin"]', "3.0");
      await page.fill('input[id="inr"]', "1.8");
      await page.fill('input[id="sodium"]', "130");

      await page.click('button:has-text("Calculate")');

      const meld = await getMeldScore(page);
      const meldNa = await getMeldNaScore(page);

      // MELD-Na should be different from MELD when MELD > 11 and Na < 137
      expect(meldNa).toBeGreaterThan(meld);
    });

    test("should NOT apply sodium correction when MELD <= 11", async ({
      page,
    }) => {
      await page.fill('input[id="creatinine"]', "1.0");
      await page.fill('input[id="bilirubin"]', "1.5");
      await page.fill('input[id="inr"]', "1.2");
      await page.fill('input[id="sodium"]', "130");

      await page.click('button:has-text("Calculate")');

      await expect(
        resultsRegion(page).getByText("MELD-Na equals MELD"),
      ).toBeVisible();

      const meld = await getMeldScore(page);
      const meldNa = await getMeldNaScore(page);

      expect(meldNa).toBe(meld);
    });

    test("should cap sodium at 125 mEq/L for MELD-Na calculation", async ({
      page,
    }) => {
      await page.fill('input[id="creatinine"]', "2.0");
      await page.fill('input[id="bilirubin"]', "4.0");
      await page.fill('input[id="inr"]', "1.8");
      await page.fill('input[id="sodium"]', "120");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Sodium set to lower bound of 125 mEq/L"),
      ).toBeVisible();
    });

    test("should cap sodium at 137 mEq/L for MELD-Na calculation", async ({
      page,
    }) => {
      await page.fill('input[id="creatinine"]', "2.0");
      await page.fill('input[id="bilirubin"]', "4.0");
      await page.fill('input[id="inr"]', "1.8");
      await page.fill('input[id="sodium"]', "145");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Sodium set to upper bound of 137 mEq/L"),
      ).toBeVisible();
    });
  });

  test.describe("Dialysis Adjustments", () => {
    test("should set creatinine to 4.0 when dialysis qualifies", async ({
      page,
    }) => {
      await page.fill('input[id="creatinine"]', "1.5");
      await page.fill('input[id="bilirubin"]', "3.0");
      await page.fill('input[id="inr"]', "1.5");
      await page.fill('input[id="sodium"]', "135");

      // Check dialysis
      await selectDialysis(page, "yes");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Creatinine set to 4.0 mg/dL (dialysis"),
      ).toBeVisible();
    });

    test("should override high creatinine with dialysis value", async ({
      page,
    }) => {
      await page.fill('input[id="creatinine"]', "5.0");
      await page.fill('input[id="bilirubin"]', "3.0");
      await page.fill('input[id="inr"]', "1.5");
      await page.fill('input[id="sodium"]', "135");

      // Check dialysis
      await selectDialysis(page, "yes");

      await page.click('button:has-text("Calculate")');

      // Should show dialysis note, not the Cr capped note
      await expect(
        page.locator("text=Creatinine set to 4.0 mg/dL (dialysis"),
      ).toBeVisible();
    });
  });

  test.describe("Lower Bound Adjustments", () => {
    test("should set creatinine lower bound to 1.0", async ({ page }) => {
      await page.fill('input[id="creatinine"]', "0.5");
      await page.fill('input[id="bilirubin"]', "2.0");
      await page.fill('input[id="inr"]', "1.5");
      await page.fill('input[id="sodium"]', "135");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Creatinine set to lower bound of 1.0 mg/dL"),
      ).toBeVisible();
    });

    test("should set bilirubin lower bound to 1.0", async ({ page }) => {
      await page.fill('input[id="creatinine"]', "1.5");
      await page.fill('input[id="bilirubin"]', "0.5");
      await page.fill('input[id="inr"]', "1.5");
      await page.fill('input[id="sodium"]', "135");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Bilirubin set to lower bound of 1.0 mg/dL"),
      ).toBeVisible();
    });

    test("should set INR lower bound to 1.0", async ({ page }) => {
      await page.fill('input[id="creatinine"]', "1.5");
      await page.fill('input[id="bilirubin"]', "2.0");
      await page.fill('input[id="inr"]', "0.9");
      await page.fill('input[id="sodium"]', "135");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=INR set to lower bound of 1.0"),
      ).toBeVisible();
    });
  });

  test.describe("Upper Bound Adjustments", () => {
    test("should cap creatinine at 4.0 (without dialysis)", async ({
      page,
    }) => {
      await page.fill('input[id="creatinine"]', "6.0");
      await page.fill('input[id="bilirubin"]', "3.0");
      await page.fill('input[id="inr"]', "1.5");
      await page.fill('input[id="sodium"]', "135");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Creatinine capped at 4.0 mg/dL"),
      ).toBeVisible();
    });

    test("should cap MELD score at minimum of 6", async ({ page }) => {
      // With all inputs at/below the lower bounds, every component is floored to
      // its minimum, so MELD bottoms out at 6 (the lowest possible MELD score).
      await page.fill('input[id="creatinine"]', "0.5");
      await page.fill('input[id="bilirubin"]', "0.3");
      await page.fill('input[id="inr"]', "0.9");
      await page.fill('input[id="sodium"]', "140");

      await page.click('button:has-text("Calculate")');

      expect(await getMeldScore(page)).toBe(6);
      // Lower-bound clamping notes for each component should be shown.
      await expect(
        page.locator("text=Creatinine set to lower bound of 1.0 mg/dL"),
      ).toBeVisible();
    });

    test("should cap MELD score at maximum of 40", async ({ page }) => {
      await page.fill('input[id="creatinine"]', "4.0");
      await page.fill('input[id="bilirubin"]', "50.0");
      await page.fill('input[id="inr"]', "10.0");
      await page.fill('input[id="sodium"]', "135");

      await page.click('button:has-text("Calculate")');

      expect(await getMeldScore(page)).toBe(40);
    });
  });

  test.describe("Legacy educational interpretation", () => {
    test("does not turn a MELD-Na result below 15 into management advice", async ({ page }) => {
      await page.fill('input[id="creatinine"]', "1.2");
      await page.fill('input[id="bilirubin"]', "1.5");
      await page.fill('input[id="inr"]', "1.3");
      await page.fill('input[id="sodium"]', "138");

      await page.click('button:has-text("Calculate")');

      await expect(
        resultsRegion(page).getByText(
          /comparison and education only\. Current OPTN allocation uses MELD 3\.0/i,
        ),
      ).toBeVisible();
      await expect(resultsRegion(page)).not.toContainText("Monitor closely");
    });

    test("does not turn a MELD-Na result from 15 through 24 into listing advice", async ({
      page,
    }) => {
      await page.fill('input[id="creatinine"]', "1.6");
      await page.fill('input[id="bilirubin"]', "2.5");
      await page.fill('input[id="inr"]', "1.5");
      await page.fill('input[id="sodium"]', "133");

      await page.click('button:has-text("Calculate")');

      await expect(
        resultsRegion(page).getByText(
          /does not determine transplant evaluation, listing, priority, monitoring, or treatment/i,
        ),
      ).toBeVisible();
      await expect(resultsRegion(page)).not.toContainText(
        "Candidate for transplant listing",
      );
    });

    test("does not turn a MELD-Na result of at least 25 into priority advice", async ({
      page,
    }) => {
      await page.fill('input[id="creatinine"]', "3.0");
      await page.fill('input[id="bilirubin"]', "10.0");
      await page.fill('input[id="inr"]', "2.2");
      await page.fill('input[id="sodium"]', "128");

      await page.click('button:has-text("Calculate")');

      await expect(
        resultsRegion(page).getByText(
          /does not determine transplant evaluation, listing, priority, monitoring, or treatment/i,
        ),
      ).toBeVisible();
      await expect(resultsRegion(page)).not.toContainText(
        "High priority for transplantation",
      );
    });
  });

  test.describe("Input Validation", () => {
    test("should show error for missing inputs", async ({ page }) => {
      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Please enter all required values"),
      ).toBeVisible();
    });

    test("should show error for creatinine out of range (too low)", async ({
      page,
    }) => {
      await page.fill('input[id="creatinine"]', "0.009");
      await page.fill('input[id="bilirubin"]', "2.0");
      await page.fill('input[id="inr"]', "1.5");
      await page.fill('input[id="sodium"]', "135");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Creatinine must be between 0.01 and 40 mg/dL"),
      ).toBeVisible();
    });

    test("should show error for creatinine out of range (too high)", async ({
      page,
    }) => {
      await page.fill('input[id="creatinine"]', "40.01");
      await page.fill('input[id="bilirubin"]', "2.0");
      await page.fill('input[id="inr"]', "1.5");
      await page.fill('input[id="sodium"]', "135");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Creatinine must be between 0.01 and 40 mg/dL"),
      ).toBeVisible();
    });

    test("should show error for bilirubin out of range", async ({ page }) => {
      await page.fill('input[id="creatinine"]', "1.5");
      await page.fill('input[id="bilirubin"]', "99.01");
      await page.fill('input[id="inr"]', "1.5");
      await page.fill('input[id="sodium"]', "135");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Bilirubin must be between 0 and 99 mg/dL"),
      ).toBeVisible();
    });

    test("should show error for INR out of range", async ({ page }) => {
      await page.fill('input[id="creatinine"]', "1.5");
      await page.fill('input[id="bilirubin"]', "2.0");
      await page.fill('input[id="inr"]', "99.01");
      await page.fill('input[id="sodium"]', "135");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=INR must be between 0.5 and 99"),
      ).toBeVisible();
    });

    test("should show error for sodium out of range (too low)", async ({
      page,
    }) => {
      await page.fill('input[id="creatinine"]', "1.5");
      await page.fill('input[id="bilirubin"]', "2.0");
      await page.fill('input[id="inr"]', "1.5");
      await page.fill('input[id="sodium"]', "99.9");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Sodium must be between 100 and 200 mEq/L"),
      ).toBeVisible();
    });

    test("should show error for sodium out of range (too high)", async ({
      page,
    }) => {
      await page.fill('input[id="creatinine"]', "1.5");
      await page.fill('input[id="bilirubin"]', "2.0");
      await page.fill('input[id="inr"]', "1.5");
      await page.fill('input[id="sodium"]', "200.1");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Sodium must be between 100 and 200 mEq/L"),
      ).toBeVisible();
    });

    test("should reject albumin outside the official OPTN input domain", async ({
      page,
    }) => {
      await selectCurrentMeld3(page);
      await fillMeld3Inputs(page, {
        age: "45",
        sex: "male",
        creatinine: "1.5",
        bilirubin: "2.0",
        inr: "1.5",
        sodium: "135",
        albumin: "9.91",
      });

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Albumin must be between 0.50 and 9.90 g/dL"),
      ).toBeVisible();
    });
  });

  test.describe("Edge Cases and Special Scenarios", () => {
    test("should handle normal values (healthy patient)", async ({ page }) => {
      await page.fill('input[id="creatinine"]', "1.0");
      await page.fill('input[id="bilirubin"]', "1.0");
      await page.fill('input[id="inr"]', "1.0");
      await page.fill('input[id="sodium"]', "140");

      await page.click('button:has-text("Calculate")');

      expect(await getMeldScore(page)).toBe(6);
      expect(await getMeldNaScore(page)).toBe(6);
      await expect(resultsRegion(page)).not.toContainText(/Low risk|1\.9%/i);
    });

    test("should handle borderline MELD score (exactly 11)", async ({
      page,
    }) => {
      // These values give exactly MELD = 11
      await page.fill('input[id="creatinine"]', "1.0");
      await page.fill('input[id="bilirubin"]', "2.2");
      await page.fill('input[id="inr"]', "1.2");
      await page.fill('input[id="sodium"]', "130");

      await page.click('button:has-text("Calculate")');

      expect(await getMeldScore(page)).toBe(11);
      // At MELD <= 11, sodium correction should NOT apply
      await expect(
        resultsRegion(page).getByText("MELD-Na equals MELD"),
      ).toBeVisible();
    });

    test("should handle minimal sodium (125)", async ({ page }) => {
      await page.fill('input[id="creatinine"]', "2.0");
      await page.fill('input[id="bilirubin"]', "4.0");
      await page.fill('input[id="inr"]', "1.8");
      await page.fill('input[id="sodium"]', "125");

      await page.click('button:has-text("Calculate")');

      const meld = await getMeldScore(page);
      const meldNa = await getMeldNaScore(page);

      // With Na=125, MELD-Na should be significantly higher than MELD
      expect(meldNa).toBeGreaterThan(meld);
    });

    test("should handle all lower bounds simultaneously", async ({ page }) => {
      await page.fill('input[id="creatinine"]', "0.5");
      await page.fill('input[id="bilirubin"]', "0.5");
      await page.fill('input[id="inr"]', "0.9");
      await page.fill('input[id="sodium"]', "140");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Creatinine set to lower bound"),
      ).toBeVisible();
      await expect(
        page.locator("text=Bilirubin set to lower bound"),
      ).toBeVisible();
      await expect(page.locator("text=INR set to lower bound")).toBeVisible();
    });

    test("overprecision blocks scoring and export until corrected", async ({ page }) => {
      await page.reload();
      await fillMeld3Inputs(page, {
        creatinine: 1, bilirubin: "1.0000000000000001", inr: 1,
        sodium: "135.8", albumin: "2.1400000000000001",
      });
      await selectDialysis(page, "no");
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      await calculate.click();
      await expect(resultsRegion(page)).toContainText("six decimal places");
      await expect(resultsRegion(page)).not.toContainText("Score:");
      await expect(page.getByRole("button", { name: /Copy results|Print Results/i })).toHaveCount(0);
      await page.fill("#bilirubin", "1");
      await page.fill("#albumin", "2.140001");
      await calculate.click();
      expect(await getMeld3Score(page)).toBe(9);
      await page.fill("#bilirubin", "1.000001");
      await calculate.click();
      expect(await getMeld3Score(page)).toBe(10);
      await selectLegacyMeldNa(page);
      await page.fill("#bilirubin", "1.0000001");
      await calculate.click();
      await expect(resultsRegion(page)).toContainText("six decimal places");
      await expect(resultsRegion(page)).not.toContainText("Score:");
    });

    test("should handle decimal inputs correctly", async ({ page }) => {
      await page.fill('input[id="creatinine"]', "1.23");
      await page.fill('input[id="bilirubin"]', "2.45");
      await page.fill('input[id="inr"]', "1.67");
      await page.fill('input[id="sodium"]', "134.5");

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=MELD Score:")).toBeVisible();
      await expect(page.locator("text=MELD-Na Score:")).toBeVisible();
    });
  });

  test.describe("Reference Links", () => {
    test("keeps the clinical QA reference checklist aligned with the runtime sources", () => {
      const qaDocument = readFileSync(
        "docs/calculators/hepatology/meld-3-test-data.md",
        "utf8",
      );

      expect(qaDocument).toContain(
        "OPTN/HRSA MELD and PELD Calculators User Guide",
      );
      expect(qaDocument).toContain(
        "Kim WR et al. New England Journal of Medicine 2008 - MELD-Na Development",
      );
      expect(qaDocument).not.toContain("OPTN/HRSA implementation FAQ");
      expect(qaDocument).not.toContain(
        "Kim WR et al. Gastroenterology 2008 MELD-Na paper",
      );
      expect(qaDocument).toContain(
        "Creatinine set to 3.0 mg/dL for MELD 3.0 (dialysis criterion met)",
      );
      expect(qaDocument).not.toContain("(dialysis/CVVHD rule)");
    });

    test("should display all 8 references", async ({ page }) => {
      // Expand collapsed references (CollapsibleReferences shows only 3 by default)
      const expandButton = page.getByRole("button", {
        name: /Show \d+ more reference/,
      });
      if (await expandButton.isVisible().catch(() => false)) {
        await expandButton.click();
      }

      const references = await page
        .locator('section:has-text("References") li')
        .count();
      expect(references).toBe(8);
    });

    test("should have clickable reference links", async ({ page }) => {
      const firstLink = page
        .locator('section:has-text("References") a')
        .first();
      await expect(firstLink).toHaveAttribute("href", /https?:\/\/.+/);
      await expect(firstLink).toHaveAttribute("target", "_blank");
    });

    test("should include key references", async ({ page }) => {
      // The first 3 references are visible by default.
      await expect(
        page.getByRole("link", { name: "OPTN Policy 9.1.D - MELD Score" }),
      ).toHaveAttribute("href", /optn_policies\.pdf#page=186$/);
      await expect(
        page.locator("text=OPTN/HRSA MELD and PELD Calculators User Guide"),
      ).toBeVisible();

      // Legacy MELD-Na citation is hidden until expanded.
      await page
        .getByRole("button", { name: /Show \d+ more reference/ })
        .click();
      await expect(
        page.locator("text=Kim WR et al. Gastroenterology 2021"),
      ).toBeVisible();
      await expect(
        page.getByRole("link", {
          name: "Kim WR et al. New England Journal of Medicine 2008 - MELD-Na Development",
        }),
      ).toHaveAttribute("href", "https://doi.org/10.1056/NEJMoa0801209");
      await expect(page.getByRole("link", { name: /Legacy MELD-Na formula/ }))
        .toHaveAttribute("href", /Policy_Notice_07-2015-1\.pdf#page=114$/);
      await expect(page.getByRole("link", { name: /Wiesner/ }))
        .toHaveAttribute("href", "https://pubmed.ncbi.nlm.nih.gov/12512033/");
    });
  });

  test.describe("Clinical Workflow", () => {
    test("should support complete clinical workflow", async ({ page }) => {
      // Step 1: Enter patient data
      await page.fill('input[id="creatinine"]', "2.8");
      await page.fill('input[id="bilirubin"]', "5.2");
      await page.fill('input[id="inr"]', "1.9");
      await page.fill('input[id="sodium"]', "131");

      // Step 2: Calculate
      await page.click('button:has-text("Calculate")');

      // Step 3: Verify results appear
      await expect(page.locator("text=MELD Score:")).toBeVisible();
      await expect(page.locator("text=MELD-Na Score:")).toBeVisible();
      await expect(resultsRegion(page)).toContainText("Prognosis Context:");
      await expect(resultsRegion(page)).toContainText("Dialysis criterion:");
      await expect(page.locator("text=Interpretation:")).toBeVisible();

      // Step 4: Update with dialysis
      await selectDialysis(page, "yes");
      await page.click('button:has-text("Calculate")');

      // Step 5: Verify dialysis note appears
      await expect(
        page.locator("text=Creatinine set to 4.0 mg/dL (dialysis"),
      ).toBeVisible();
    });

    test("should handle recalculation with different values", async ({
      page,
    }) => {
      // First calculation
      await page.fill('input[id="creatinine"]', "1.5");
      await page.fill('input[id="bilirubin"]', "2.0");
      await page.fill('input[id="inr"]', "1.3");
      await page.fill('input[id="sodium"]', "138");
      await page.click('button:has-text("Calculate")');

      const firstScore = await getMeldScore(page);

      // Second calculation with higher values
      await page.fill('input[id="creatinine"]', "3.0");
      await page.fill('input[id="bilirubin"]', "8.0");
      await page.fill('input[id="inr"]', "2.5");
      await page.fill('input[id="sodium"]', "128");
      await page.click('button:has-text("Calculate")');

      const secondScore = await getMeldScore(page);

      // Second MELD should be higher
      expect(secondScore).toBeGreaterThan(firstScore);
    });
  });

  test.describe("Accessibility", () => {
    test("should have proper ARIA labels", async ({ page }) => {
      const creatinineInput = page.locator('input[id="creatinine"]');
      await expect(creatinineInput).toHaveAttribute("type", "number");

      await expect(page.getByRole("radio", { name: "Yes", exact: true })).not.toBeChecked();
      await expect(page.getByRole("radio", { name: "No", exact: true })).toBeChecked();
    });

    test("should have keyboard navigation support", async ({ page }) => {
      // Tab into the first input then fill each field explicitly to avoid
      // depending on exact tab order, then assert the entered values persist.
      await page.locator('input[id="creatinine"]').focus();
      await page.keyboard.type("1.5");

      await page.locator('input[id="bilirubin"]').focus();
      await page.keyboard.type("2.0");

      await page.locator('input[id="inr"]').focus();
      await page.keyboard.type("1.3");

      await page.locator('input[id="sodium"]').focus();
      await page.keyboard.type("135");

      // Verify values entered
      await expect(page.locator('input[id="creatinine"]')).toHaveValue("1.5");
      await expect(page.locator('input[id="bilirubin"]')).toHaveValue("2.0");
      await expect(page.locator('input[id="inr"]')).toHaveValue("1.3");
      await expect(page.locator('input[id="sodium"]')).toHaveValue("135");
    });
  });
});
