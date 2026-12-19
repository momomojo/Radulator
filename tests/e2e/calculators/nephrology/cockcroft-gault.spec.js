import { test, expect } from "@playwright/test";
import { navigateToCalculator, prepareReportClipboard } from "../../../helpers/calculator-test-helper.js";
import { checkMeasurementTransfers } from "../../../helpers/measurement-transfer.js";

const CALCULATOR_NAME = "Cockcroft-Gault eCrCl";
const resultsRegion = (page) =>
  page.getByRole("status", { name: "Calculator results" });

async function chooseRadio(page, name, value) {
  await page.locator(`input[name="${name}"][value="${value}"]`).check();
}

async function fillCockcroftGault(page, overrides = {}) {
  const values = {
    age_years: "65",
    coefficient: "male",
    weight_unit: "kg",
    formula_weight: "70",
    weight_basis: "actual",
    scr_unit: "mg_dl",
    serum_creatinine: "1.2",
    ...overrides,
  };

  await page.locator("#age_years").fill(values.age_years);
  await chooseRadio(page, "coefficient", values.coefficient);
  await chooseRadio(page, "weight_unit", values.weight_unit);
  await page.locator("#formula_weight").fill(values.formula_weight);
  if (values.weight_basis !== undefined) {
    await page.locator("#weight_basis").selectOption(values.weight_basis);
  }
  await chooseRadio(page, "scr_unit", values.scr_unit);
  await page.locator("#serum_creatinine").fill(values.serum_creatinine);
}

async function calculate(page) {
  await page.getByRole("button", { name: "Calculate" }).click();
}

test.describe("Cockcroft-Gault eCrCl Calculator", () => {
  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, CALCULATOR_NAME);
  });

  test("shows the registry-derived public calculator count", async ({
    page,
  }) => {
    const medicalCalculatorCount = await page
      .locator(
        'aside button[data-calculator-id]:not([data-calculator-category="Feedback"])',
      )
      .count();

    expect(medicalCalculatorCount).toBeGreaterThan(0);
    await expect(page.getByTestId("welcome-card")).toContainText(
      `${medicalCalculatorCount} evidence-based medical calculators`,
    );

    await page.getByTestId("welcome-open-guide").click();
    await expect(page.getByTestId("guide-panel")).toBeVisible();
    await expect(page.getByTestId("guide-overlay")).toContainText(
      `suite of ${medicalCalculatorCount} evidence-based medical calculators`,
    );
  });

  test("displays approved V1 scope, fields, and references", async ({
    page,
  }) => {
    await expect(page.getByTestId("calculator-title").first()).toContainText(
      CALCULATOR_NAME,
    );
    await expect(page.getByTestId("calculator-description")).toContainText(
      "Adult legacy-label estimated creatinine clearance",
    );
    await expect(page.getByTestId("guideline-badge")).toContainText(
      "Cockcroft-Gault equation (1976) · Radulator V1",
    );
    await expect(page.getByTestId("guideline-badge")).not.toContainText(
      "approved",
    );

    const info = page.getByTestId("calculator-info");
    await expect(info).toContainText("not eGFR");
    await expect(info).toContainText("not medication-dose advice");
    await expect(info).toContainText("converts internally with:");
    await expect(info).toContainText("SCr mg/dL = SCr µmol/L / 88.4");
    await expect(info).toContainText("V1 does not auto-select");
    await expect(info).toContainText(
      "Later validation in 279 women aged 40-95 found a 0.84 factor",
    );
    await expect(info).toContainText("predates standardized creatinine assays");
    await expect(info).toContainText("no fixed patient correction");

    await expect(page.getByRole("textbox", { name: /Age/ })).toBeVisible();
    await expect(
      page.getByText("Historical male coefficient (x1.00)", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Historical female coefficient (x0.85)", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: /Formula Weight/ }),
    ).toBeVisible();
    await expect(page.getByLabel("Formula Weight Basis")).toBeVisible();
    await expect(page.getByText("Serum Creatinine Unit")).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: /Serum Creatinine/ }),
    ).toBeVisible();
    for (const id of ["age_years", "formula_weight", "serum_creatinine"]) {
      await expect(page.locator(`#${id}`)).toHaveAttribute("type", "text");
      await expect(page.locator(`#${id}`)).toHaveAttribute(
        "inputmode",
        "decimal",
      );
      await expect(page.locator(`#${id}`)).not.toHaveAttribute("min");
      await expect(page.locator(`#${id}`)).not.toHaveAttribute("step");
    }

    await expect(
      page.getByRole("heading", { name: "References" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", {
        name: /Prediction of creatinine clearance from serum creatinine/,
      }),
    ).toHaveAttribute("href", "https://pubmed.ncbi.nlm.nih.gov/1244564/");
    await page
      .getByRole("button", { name: /Show \d+ more references/ })
      .click();
    await expect(
      page.getByRole("link", {
        name: /St Peter WL, et al\. Moving forward from Cockcroft-Gault/,
      }),
    ).toHaveAttribute("href", "https://pubmed.ncbi.nlm.nih.gov/39552516/");
    await expect(
      page.getByRole("link", {
        name: /Sokoll LJ, Russell RM, Sadowski JA, Morrow FD\. Establishment of creatinine clearance reference values for older women/,
      }),
    ).toHaveAttribute("href", "https://pubmed.ncbi.nlm.nih.gov/7988015/");
  });

  test("calculates the approved deterministic source vectors", async ({
    page,
  }) => {
    await fillCockcroftGault(page);
    await calculate(page);
    await expect(resultsRegion(page)).toContainText("60.8 mL/min");
    await expect(resultsRegion(page)).toContainText(
      "Actual body weight; clinician-selected",
    );
    await expect(resultsRegion(page)).toContainText(
      "predates standardized creatinine assays",
    );
    await expect(resultsRegion(page)).toContainText(
      "No correction factor or SCr rounding is applied",
    );
    await expect(resultsRegion(page)).toContainText(
      "Creatinine clearance can exceed measured GFR",
    );
    await expect(resultsRegion(page)).toContainText(
      "No fixed patient correction is applied",
    );

    await page.reload();
    await fillCockcroftGault(page, {
      coefficient: "female",
      weight_basis: "ideal",
    });
    await calculate(page);
    await expect(resultsRegion(page)).toContainText("51.6 mL/min");
    await expect(resultsRegion(page)).toContainText("x0.85");
    await expect(resultsRegion(page)).toContainText(
      "historical binary coefficients",
    );
    await expect(resultsRegion(page)).toContainText(
      "later study in 279 women aged 40-95 validated the approach and estimated a 0.84 factor",
    );
    await expect(resultsRegion(page)).toContainText(
      "unknown, transgender, or intersex",
    );

    await page.reload();
    await fillCockcroftGault(page, {
      age_years: "90",
      coefficient: "female",
      formula_weight: "45",
      weight_basis: "other",
      serum_creatinine: "0.7",
    });
    await calculate(page);
    await expect(resultsRegion(page)).toContainText("37.9 mL/min");
    await expect(resultsRegion(page)).toContainText(
      "Other clinician-selected formula weight",
    );
  });

  test("uses exact internal /88.4 conversion for µmol/L serum creatinine", async ({
    page,
  }) => {
    await fillCockcroftGault(page, {
      age_years: "80",
      formula_weight: "60",
      weight_basis: "adjusted",
      scr_unit: "umol_l",
      serum_creatinine: "120",
    });

    await calculate(page);

    const results = resultsRegion(page);
    await expect(results).toContainText("36.8 mL/min");
    await expect(results).toContainText("Entered: 120 µmol/L");
    await expect(results).toContainText("Working value: 1.3574660633484161 mg/dL");
    await expect(results).toContainText("120 ÷ 88.4");
    await expect(results).toContainText("Extra digits preserve the calculation");
    await expect(results).not.toContainText("1.3575 mg/dL");
    await expect(results).not.toContainText("36.9 mL/min");
  });

  test("shows re-enterable converted working values without changing the estimate", async ({
    page,
  }) => {
    await fillCockcroftGault(page, {
      age_years: "60",
      weight_unit: "lb",
      formula_weight: "100",
      serum_creatinine: "0.84",
    });
    await calculate(page);

    let results = resultsRegion(page);
    await expect(results).toContainText("60.0 mL/min");
    await expect(results).toContainText("Entered: 100 lb");
    await expect(results).toContainText("Working value: 45.359237 kg");
    await expect(results).toContainText("100 × 0.45359237 kg/lb");
    await expect(results).not.toContainText("45.4 kg");

    await chooseRadio(page, "weight_unit", "kg");
    await page.locator("#formula_weight").fill("45.359237");
    await calculate(page);
    results = resultsRegion(page);
    await expect(results).toContainText("60.0 mL/min");

    await page.reload();
    await fillCockcroftGault(page, {
      age_years: "57",
      formula_weight: "66",
      scr_unit: "umol_l",
      serum_creatinine: "112",
    });
    await calculate(page);
    results = resultsRegion(page);
    await expect(results).toContainText("60.1 mL/min");
    await expect(results).toContainText("Age: 57 years");
    await expect(results).toContainText("Entered: 112 µmol/L");
    await expect(results).toContainText("Working value: 1.2669683257918551 mg/dL");
    await expect(results).toContainText("112 ÷ 88.4");
    await expect(results).not.toContainText("1.2670 mg/dL");

    await chooseRadio(page, "scr_unit", "mg_dl");
    await page.locator("#serum_creatinine").fill("1.2669683257918551");
    await calculate(page);
    await expect(resultsRegion(page)).toContainText("60.1 mL/min");
  });

  for (const [weight, scr] of [["100", "88.4"], ["100.0", "88.40"]]) {
    test(`preserves ${weight} lb and ${scr} µmol/L on screen, in copy and print`, async ({ page, browserName }) => {
      const clipboard = await prepareReportClipboard(page, browserName);
      await fillCockcroftGault(page, {
        weight_unit: "lb", formula_weight: weight,
        scr_unit: "umol_l", serum_creatinine: scr,
      });
      await calculate(page);
      const results = resultsRegion(page);
      const expected = [
        `Entered: ${weight} lb. Working value: 45.359237 kg`,
        `Entered: ${scr} µmol/L. Working value: 1 mg/dL`,
      ];
      for (const text of expected) await expect(results).toContainText(text);
      await page.getByRole("button", { name: "Copy results", exact: true }).click();
      const report = await clipboard();
      for (const text of expected) expect(report).toContain(text);
      await page.emulateMedia({ media: "print" });
      for (const text of expected) await expect(results.getByText(text)).toBeVisible();
    });
  }

  test("changing creatinine units requires re-entry and preserves the actual decimal input", async ({ page }) => {
    await fillCockcroftGault(page, { age_years: "72", formula_weight: "72", serum_creatinine: "1" });
    await calculate(page);
    await expect(resultsRegion(page)).toContainText("68.0 mL/min");
    await chooseRadio(page, "scr_unit", "umol_l");
    await expect(resultsRegion(page)).toHaveCount(0);
    await expect(page.locator("#serum_creatinine")).toHaveValue("");
    await expect(page.locator("#formula_weight")).toHaveValue("72");
    await calculate(page);
    await expect(resultsRegion(page)).toContainText("positive serum creatinine");
    await expect(page.getByRole("button", { name: "Copy results" })).toHaveCount(0);
    await page.locator("#serum_creatinine").fill("88.4");
    await calculate(page);
    await expect(resultsRegion(page)).toContainText("88.4 µmol/L");
    await expect(resultsRegion(page)).toContainText("68.0 mL/min");
    await chooseRadio(page, "scr_unit", "mg_dl");
    await expect(page.locator("#serum_creatinine")).toHaveValue("");
  });

  test("changing formula weight units or basis never relabels the old measurement", async ({ page }) => {
    await fillCockcroftGault(page);
    await calculate(page);
    await chooseRadio(page, "weight_unit", "lb");
    await expect(resultsRegion(page)).toHaveCount(0);
    await expect(page.locator("#formula_weight")).toHaveValue("");
    await expect(page.locator("#serum_creatinine")).toHaveValue("1.2");
    await page.locator("#formula_weight").fill("154.3");
    await calculate(page);
    await expect(resultsRegion(page)).toContainText("60.8 mL/min");
    await page.locator("#weight_basis").selectOption("adjusted");
    await expect(page.locator("#formula_weight")).toHaveValue("");
    await calculate(page);
    await expect(resultsRegion(page)).toContainText("positive formula weight");
    await expect(page.getByRole("button", { name: "Print Results" })).toHaveCount(0);
  });

  test("a decimal comma needs correction before a new report can be copied", async ({ page }) => {
    await fillCockcroftGault(page, {
      age_years: "72", coefficient: "male", formula_weight: "72",
      weight_unit: "kg", scr_unit: "mg_dl", serum_creatinine: "1",
    });
    await calculate(page);
    await expect(resultsRegion(page)).toContainText("68.0 mL/min");
    const lab = page.locator("#serum_creatinine");
    await lab.clear();
    await lab.pressSequentially("1,7");
    await expect(lab).toHaveValue("1,7");
    await expect(resultsRegion(page)).toHaveCount(0);
    await calculate(page);
    await expect(resultsRegion(page)).toContainText("Use a period for decimals.");
    await expect(page.getByRole("button", { name: "Copy results" })).toHaveCount(0);
    await lab.fill("1.7");
    await calculate(page);
    await expect(resultsRegion(page)).toContainText("40.0 mL/min");
  });

  test("rounds one-decimal output with half-up behavior", async ({ page }) => {
    await fillCockcroftGault(page, {
      formula_weight: "35.376",
      weight_basis: "ideal",
      serum_creatinine: "1",
    });

    await calculate(page);

    await expect(resultsRegion(page)).toContainText("36.9 mL/min");
  });

  test("enforces adult age boundary and warns above derivation range", async ({
    page,
  }) => {
    await fillCockcroftGault(page, {
      age_years: "17",
      serum_creatinine: "1.0",
    });
    await calculate(page);
    await expect(resultsRegion(page)).toContainText("adult-only");

    await page.reload();
    await fillCockcroftGault(page, {
      age_years: "18",
      serum_creatinine: "1.0",
    });
    await calculate(page);
    await expect(resultsRegion(page)).toContainText("118.6 mL/min");

    await page.reload();
    await fillCockcroftGault(page, {
      age_years: "93",
      formula_weight: "60",
      weight_basis: "ideal",
      serum_creatinine: "1.0",
    });
    await calculate(page);
    await expect(resultsRegion(page)).toContainText("39.2 mL/min");
    await expect(resultsRegion(page)).toContainText("above 92 years");
  });

  test("rejects nonpositive input and missing visible weight basis", async ({
    page,
  }) => {
    await fillCockcroftGault(page, {
      serum_creatinine: "0",
    });
    await calculate(page);
    await expect(resultsRegion(page)).toContainText(
      "valid positive serum creatinine",
    );

    await page.reload();
    await page.locator("#age_years").fill("65");
    await chooseRadio(page, "coefficient", "male");
    await chooseRadio(page, "weight_unit", "kg");
    await page.locator("#formula_weight").fill("70");
    await chooseRadio(page, "scr_unit", "mg_dl");
    await page.locator("#serum_creatinine").fill("1.0");
    await calculate(page);
    await expect(resultsRegion(page)).toContainText(
      "visible formula weight basis",
    );
  });

  test("shows selected formula weight basis without automatic helper", async ({
    page,
  }) => {
    const bases = [
      ["actual", "Actual body weight"],
      ["ideal", "Ideal body weight"],
      ["adjusted", "Adjusted body weight"],
      ["other", "Other clinician-selected formula weight"],
    ];

    for (const [basisValue, basisText] of bases) {
      await page.reload();
      await fillCockcroftGault(page, {
        weight_basis: basisValue,
        serum_creatinine: "1.0",
      });
      await calculate(page);
      await expect(resultsRegion(page)).toContainText(basisText);
      await expect(resultsRegion(page)).toContainText(
        "no automatic weight selection applied",
      );
    }
  });

  test("works on mobile with labelled controls and calculator reset on switch", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await fillCockcroftGault(page, {
      scr_unit: "umol_l",
      serum_creatinine: "120",
    });
    await calculate(page);

    await expect(resultsRegion(page)).toBeVisible();
    await expect(resultsRegion(page)).toContainText("53.7 mL/min");
    await expect(
      page.getByRole("button", { name: "Open navigation menu" }),
    ).toBeVisible();

    await navigateToCalculator(page, "Mehran CIN Risk Score");
    await navigateToCalculator(page, CALCULATOR_NAME);

    await expect(page.locator("#age_years")).toHaveValue("");
    await expect(resultsRegion(page)).not.toBeVisible();
    await expect(page.getByRole("button", { name: "Calculate" })).toBeVisible();
  });

  test("rejects multiline paste and drop for every measurement field", async ({
    page,
  }) => {
    await fillCockcroftGault(page);
    await calculate(page);
    await checkMeasurementTransfers(
      page,
      ["age_years", "formula_weight", "serum_creatinine"],
      "60.8 mL/min",
    );
  });
});
