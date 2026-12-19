import { test, expect } from "@playwright/test";
import { navigateToCalculator } from "../../../helpers/calculator-test-helper.js";

// ACR Lung-RADS v2026, assessment table pp. 1–2 and companion notes.
// https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/Lung-RADS/Lung-RADS-v2026-Table-and-Notes.pdf
const run = (page) =>
  page.getByRole("button", { name: "Calculate", exact: true });
const result = (page) =>
  page.getByRole("status", { name: "Calculator results" });
const copy = (page) =>
  page.getByRole("button", { name: "Copy results", exact: true });
const select = (page, id, answer) =>
  page.locator('label[for="' + id + "-" + answer + '"]').click();
async function enter(page, values) {
  for (const [id, value] of Object.entries(values)) {
    if (typeof value === "number")
      await page.locator("#" + id).fill(String(value));
    else await select(page, id, value);
  }
}
async function assess(page, expected, advice) {
  await run(page).click();
  await expect(result(page)).toContainText("Lung-RADS Category: " + expected);
  await expect(result(page)).toContainText(advice);
  await expect(result(page)).not.toContainText(
    /malignancy risk:|Infinity|NaN|v2022/i,
  );
}
async function hold(page, reason) {
  await run(page).click();
  await expect(result(page)).toContainText(reason);
  await expect(result(page)).not.toContainText("Lung-RADS Category:");
  await expect(copy(page)).toHaveCount(0);
}
async function printedText(page) {
  const pdf = await page.pdf({
    format: "Letter",
    printBackground: true,
    preferCSSPageSize: true,
  });
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const document = await getDocument({
    data: new Uint8Array(pdf),
    isEvalSupported: false,
  }).promise;
  try {
    const pages = [];
    for (let number = 1; number <= document.numPages; number++) {
      const content = await (await document.getPage(number)).getTextContent();
      pages.push(content.items.map((item) => item.str).join(""));
    }
    // Chromium can split a word into several positioned PDF text runs.
    const text = pages.join("").replace(/\s+/g, "");
    expect(text).toContain("Lung-RADS");
    return text;
  } finally {
    await document.destroy();
  }
}

test.describe("Lung-RADS v2026 screening CT", () => {
  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, "Lung-RADS v2026");
  });
  for (const input of [
    { nodule_type: "ground_glass", ggn_size: 30, ggn_change: "new" },
    { nodule_type: "airway", airway: "proximal" },
  ]) {
    test(
      input.nodule_type + " escalated to 4X keeps the referral pathway",
      async ({ page }) => {
        await enter(page, {
          prior_ct: "yes",
          ...input,
          suspicious_features: "lymphadenopathy",
        });
        await assess(page, "4X", "Refer for further clinical evaluation");
        await expect(result(page)).not.toContainText(
          /tissue sampling|PET|LDCT|Low-dose CT/i,
        );
      },
    );
  }
  test("comparison choices separate a single threshold crossing from serial growth and stepped follow-up", async ({
    page,
  }) => {
    await enter(page, { prior_ct: "yes", nodule_type: "solid", solid_size: 8 });
    await expect(
      page.locator('label[for="solid_change-crossed"]'),
    ).toContainText("without serial slow growth");
    await expect(
      page.locator('label[for="solid_change-stable"]'),
    ).toContainText("Stable");
    await select(page, "solid_change", "slow");
    await select(page, "suspicious_features", "none");
    await assess(page, "4B", "multidisciplinary");
    await enter(page, { nodule_type: "step", step: "four_a" });
    await assess(page, "3", "6 months");
  });
  test("a revised short-interval measurement needs a compatible comparison", async ({
    page,
  }) => {
    await enter(page, {
      prior_ct: "after_zero",
      nodule_type: "ground_glass",
      ggn_size: 30,
      ggn_change: "crossed",
      suspicious_features: "none",
    });
    await assess(page, "3", "6 months");
    const print = await printedText(page);
    expect(print).toContain("Lung-RADSCategory:");
    expect(print).toContain("Low-doseCTin6months");
    await page.locator("#ggn_size").fill("31");
    await expect(result(page)).toHaveCount(0);
    await hold(page, "Recheck the 1–3 month comparison");
    expect(await printedText(page)).not.toMatch(
      /Lung-RADSCategory:|Management:/,
    );
    await select(page, "ggn_change", "growing");
    await assess(page, "4B", "multidisciplinary discussion");
  });
  test("incompatible 2-mm growth histories hold the result and recover after correction", async ({
    page,
  }) => {
    await enter(page, {
      prior_ct: "yes",
      nodule_type: "solid",
      solid_size: 1,
      solid_change: "growing",
      suspicious_features: "none",
    });
    await run(page).click();
    await expect(result(page)).toContainText("below 2 mm");
    await expect(result(page)).not.toContainText("Lung-RADS Category:");
    await expect(copy(page)).toHaveCount(0);
    expect(await printedText(page)).not.toMatch(
      /Lung-RADSCategory:|Management:/,
    );

    await page.locator("#solid_size").fill("2");
    await assess(page, "4A", "3 months");
    await expect(copy(page)).toHaveCount(1);

    await select(page, "nodule_type", "part_solid");
    await enter(page, {
      part_solid_total: 9,
      part_solid_solid: 1,
      part_solid_change: "growing_solid",
      suspicious_features: "none",
    });
    await run(page).click();
    await expect(result(page)).toContainText("below 2 mm");
    await expect(result(page)).not.toContainText("Lung-RADS Category:");
    await expect(copy(page)).toHaveCount(0);
    expect(await printedText(page)).not.toMatch(
      /Lung-RADSCategory:|Management:/,
    );

    await page.locator("#part_solid_solid").fill("2");
    await assess(page, "4A", "3 months");
    await expect(copy(page)).toHaveCount(1);
  });

  test("current guideline and screening context are visible", async ({
    page,
  }) => {
    await expect(page.getByTestId("calculator-title").first()).toHaveText(
      "Lung-RADS v2026",
    );
    await expect(
      page.locator('a[href$="Lung-RADS-v2026-Table-and-Notes.pdf"]').first(),
    ).toBeVisible();
    await expect(page.locator("#solid_size")).toHaveCount(0);
    await expect(page.locator('input[name="nodule_type"]')).toHaveCount(0);
    await hold(page, "Screening CT context");
  });
  for (const [prior, code, note] of [
    ["no_expected", "0", "Compare"],
    ["incomplete", "0", "additional"],
  ]) {
    test("temporary 0 for " + prior, async ({ page }) => {
      await select(page, "prior_ct", prior);
      await assess(page, code, note);
    });
  }
  test("cancer staging is outside screening", async ({ page }) => {
    await select(page, "prior_ct", "cancer");
    await hold(page, "staging");
  });
  for (const [type, grade, advice] of [
    ["none", "1", "12 months"],
    ["benign", "1", "12 months"],
    ["resolved", "1", "12 months"],
    ["chronic", "2", "referral"],
    ["infection", "0", "1–3 months"],
  ]) {
    test("selected exam finding " + type, async ({ page }) => {
      await enter(page, { prior_ct: "yes", nodule_type: type });
      await assess(page, grade, advice);
    });
  }
  for (const [change, mm, grade] of [
    ["new", 3, "2"],
    ["new", 4, "3"],
    ["new", 5, "3"],
    ["new", 6, "4A"],
    ["new", 7, "4A"],
    ["new", 8, "4B"],
    ["", 5, "2"],
    ["", 6, "3"],
    ["", 8, "4A"],
    ["", 15, "4B"],
    ["slow", 7, "2"],
    ["slow", 8, "4B"],
    ["growing", 7, "4A"],
    ["growing", 8, "4B"],
    ["crossed", 6, "3"],
  ]) {
    test(
      "solid " + (change || "baseline") + " " + mm + " mm",
      async ({ page }) => {
        await enter(page, {
          prior_ct: change ? "yes" : "no_not_expected",
          nodule_type: "solid",
          solid_size: mm,
        });
        if (change) await select(page, "solid_change", change);
        await select(page, "suspicious_features", "none");
        await assess(
          page,
          grade,
          {
            2: "12 months",
            3: "6 months",
            "4A": "3 months",
            "4B": "diagnostic evaluation",
          }[grade],
        );
        if (grade === "4B") await expect(result(page)).toContainText("PET/CT");
        else await expect(result(page)).not.toContainText("PET/CT");
      },
    );
  }
  test("a new large solid at the first infection follow-up requires a fresh nonzero assessment", async ({
    page,
  }) => {
    await enter(page, {
      prior_ct: "after_zero",
      nodule_type: "solid",
      solid_size: 10,
      solid_change: "new",
      suspicious_features: "none",
    });
    await expect(page.locator("#nodule_type-infection")).toHaveCount(0);
    await assess(page, "2", "short-interval exception");
  });
  test("juxtapleural exemption is limited to the selected morphology and size under 10 mm", async ({
    page,
  }) => {
    await enter(page, {
      prior_ct: "yes",
      nodule_type: "perifissural",
      solid_size: 9,
    });
    await assess(page, "1", "12 months");
    await page.locator("#solid_size").fill("10");
    await hold(page, "less than 10");
  });
  for (const [change, total, solid, grade] of [
    ["", 5, 2, "2"],
    ["", 6, 4, "3"],
    ["", 10, 6, "4A"],
    ["", 10, 8, "4B"],
    ["new", 5, 2, "3"],
    ["new_solid", 5, 2, "4A"],
    ["growing_solid", 10, 4, "4B"],
    ["slow", 9, 4, "4B"],
  ]) {
    test(
      "part-solid " +
        (change || "baseline") +
        " " +
        total +
        " and " +
        solid +
        " mm",
      async ({ page }) => {
        await enter(page, {
          prior_ct: change ? "yes" : "no_not_expected",
          nodule_type: "part_solid",
          part_solid_total: total,
          part_solid_solid: solid,
        });
        if (change) await select(page, "part_solid_change", change);
        await select(page, "suspicious_features", "none");
        await assess(page, grade, "mm solid component");
        if (solid < 8)
          await expect(result(page)).not.toContainText("PET/CT is an option");
      },
    );
  }
  for (const [change, mm, grade] of [
    ["", 5, "1"],
    ["new", 6, "2"],
    ["new", 30, "3"],
    ["stable", 30, "2"],
    ["growing", 30, "4B"],
  ]) {
    test("pure GGN " + (change || "baseline") + " " + mm, async ({ page }) => {
      await enter(page, {
        prior_ct: change ? "yes" : "no_not_expected",
        nodule_type: "ground_glass",
        ggn_size: mm,
      });
      if (change) await select(page, "ggn_change", change);
      if (change === "stable")
        await select(page, "stability_history", "routine");
      await select(page, "suspicious_features", "none");
      await assess(page, grade, grade === "4B" ? "Refer" : "months");
      await expect(result(page)).not.toContainText(/tissue sampling|PET\/CT/);
    });
  }
  for (const [history, grade] of [
    ["proximal", "4A"],
    ["persistent", "4B"],
    ["growing_sub", "4B"],
    ["sub", "2"],
  ]) {
    test("airway " + history, async ({ page }) => {
      await enter(page, {
        prior_ct: "yes",
        nodule_type: "airway",
        airway: history,
        suspicious_features: "none",
      });
      await assess(page, grade, grade === "4B" ? "Refer" : "months");
    });
  }
  for (const [cyst_features, grade] of [
    ["cyst_grows", "3"],
    ["wall_grows", "4B"],
    ["multi_grows", "4A"],
    ["multi_solid", "4B"],
  ]) {
    test("atypical pulmonary cyst " + cyst_features, async ({ page }) => {
      await enter(page, {
        prior_ct: "yes",
        nodule_type: "atypical_cyst",
        cyst_features,
        suspicious_features: "none",
      });
      await assess(
        page,
        grade,
        grade === "4B" ? "diagnostic evaluation" : "months",
      );
    });
  }
  test("4X is distinct, S is independent and a changed assessment clears old findings", async ({
    page,
  }) => {
    await enter(page, {
      prior_ct: "yes",
      nodule_type: "solid",
      solid_size: 5,
      solid_change: "new",
      suspicious_features: "spiculation",
    });
    await page.locator("#significant").click();
    await assess(page, "4X", "diagnostic evaluation");
    await expect(result(page)).toContainText("Modifier: S");
    await expect(result(page)).not.toContainText(
      /PET\/CT is an option|4X Modifier/,
    );
    await select(page, "prior_ct", "no_not_expected");
    await expect(result(page)).toHaveCount(0);
    await expect(page.locator("#significant")).not.toBeChecked();
    await select(page, "nodule_type", "solid");
    await expect(page.locator("#solid_size")).toHaveValue("");
    await expect(page.locator("#solid_change-new")).toHaveCount(0);
    await expect(
      page.locator("#suspicious_features-spiculation"),
    ).not.toBeChecked();
    await page.locator("#solid_size").fill("5");
    await hold(page, "Additional imaging features");
    await select(page, "suspicious_features", "none");
    await assess(page, "2", "12 months");
  });
  for (const [type, sizes, field, initial, prior, follow] of [
    ["solid", { solid_size: 5 }, "solid_change", "growing", "4A", "stable"],
    [
      "part_solid",
      { part_solid_total: 5, part_solid_solid: 4 },
      "part_solid_change",
      "new_solid",
      "4B",
      "stable",
    ],
    ["ground_glass", { ggn_size: 30 }, "ggn_change", "growing", "4B", "stable"],
    [
      "ground_glass",
      { ggn_size: 30 },
      "ggn_change",
      "growing",
      "4B",
      "decreased",
    ],
  ]) {
    test(
      type + " " + follow + " requires prior management review",
      async ({ page }) => {
        await enter(page, {
          prior_ct: "yes",
          nodule_type: type,
          ...sizes,
          [field]: initial,
          suspicious_features: "none",
        });
        await assess(page, prior, prior === "4A" ? "3 months" : "evaluation");
        if (follow === "decreased") await page.locator("#ggn_size").fill("29");
        await select(page, field, follow);
        await hold(page, "prior management");
        await select(page, "stability_history", "unresolved");
        await hold(page, "stepped pathway");
        await expect(result(page)).not.toContainText("12 months");
        await select(page, "stability_history", "uncertain");
        await hold(page, "stepped pathway");
        await select(page, "stability_history", "routine");
        await assess(page, "2", "12 months");
        await expect(result(page)).toContainText(/prior category 1 or 2/i);
        const measurement = Object.keys(sizes)[0];
        await page.locator("#" + measurement).fill("4");
        await expect(
          page.locator("#stability_history-routine"),
        ).not.toBeChecked();
        await expect(copy(page)).toHaveCount(0);
        await page.locator("#" + measurement).fill(String(sizes[measurement]));
        await select(page, "stability_history", "routine");
        await select(page, field, initial);
        await select(page, field, follow);
        await hold(page, "prior management");
        if (type === "solid") {
          const pdf = await printedText(page);
          expect(pdf).not.toMatch(/ScreeningCTin12months|Lung-RADSCategory:2/);
        }
      },
    );
  }
  test("a previously referred airway nodule cannot use a stepped downgrade", async ({
    page,
  }) => {
    await enter(page, {
      prior_ct: "yes",
      nodule_type: "airway",
      airway: "growing_sub",
      suspicious_features: "none",
    });
    await assess(page, "4B", "evaluation");
    await select(page, "airway", "stable_sub");
    await hold(page, "prior management");
    await select(page, "stability_history", "unresolved");
    await hold(page, "prior airway referral");
    await select(page, "stability_history", "routine");
    await assess(page, "2", "12 months");
  });
  test("stability cannot erase the previous category without a qualifying interval", async ({
    page,
  }) => {
    await enter(page, {
      prior_ct: "yes",
      nodule_type: "solid",
      solid_size: 16,
      solid_change: "stable",
      suspicious_features: "none",
    });
    await hold(page, "prior management");
    await select(page, "stability_history", "routine");
    await hold(page, "stepped pathway");
    await select(page, "nodule_type", "step");
    await hold(page, "Confirm prior");
    for (const [step, code] of [
      ["four_b", "4A"],
      ["four_a", "3"],
      ["three", "2"],
    ]) {
      await select(page, "step", step);
      await assess(page, code, "months");
    }
  });
  test("missing comparisons, invalid diameters and hidden measurements", async ({
    page,
  }) => {
    await enter(page, {
      prior_ct: "yes",
      nodule_type: "solid",
      solid_size: 8,
      suspicious_features: "none",
    });
    await hold(page, "Solid nodule comparison");
    await select(page, "solid_change", "new");
    await assess(page, "4B", "PET/CT");
    for (const amount of ["", "-2", "0", "6.5"]) {
      await page.locator("#solid_size").fill(amount);
      await hold(page, "whole-mm");
    }
    await enter(page, {
      nodule_type: "part_solid",
      part_solid_total: 6,
      part_solid_solid: 8,
      part_solid_change: "new",
      suspicious_features: "none",
    });
    await hold(page, "cannot exceed");
    await select(page, "nodule_type", "solid");
    await expect(page.locator("#solid_size")).toHaveValue("");
    await expect(page.locator("#solid_change-new")).not.toBeChecked();
  });
  test("mobile calculations display without horizontal overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await enter(page, {
      prior_ct: "yes",
      nodule_type: "solid",
      solid_size: 7,
      solid_change: "new",
      suspicious_features: "none",
    });
    await assess(page, "4A", "3 months");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
  });
});
