import { test, expect } from "@playwright/test";
import { navigateToCalculator } from "../../../helpers/calculator-test-helper.js";

async function confirmMRIExam(page, interval = "14.99") {
  await page.locator('label[for="mri_population-average_nonacute"]').click();
  await page.locator('label[for="mri_protocol-acr_dce"]').click();
  if (interval) await page.locator("#mri_dce_interval_s").fill(interval);
}

async function chooseValidatedMRILesion(page, finding) {
  await page.locator(`label[for="mri_finding-${finding}"]`).click();
  await page.locator('label[for="mri_prior_us-indeterminate"]').click();
}

async function chooseShoulderedCurve(page, slope) {
  await page.locator("#mri_dce_interval_s").fill("14.99");
  await page.locator('label[for="mri_tic-shoulder_plateau"]').click();
  await page.locator('label[for="mri_myometrial_reference-available"]').click();
  await page.locator(`label[for="mri_tic_slope-${slope}"]`).click();
}

async function printedReportText(page) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await getDocument({ data: new Uint8Array(await page.pdf()), useSystemFonts: true }).promise;
  try {
    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const content = await (await pdf.getPage(n)).getTextContent();
      pages.push(content.items.map((item) => item.str).join(""));
    }
    return pages.join("").replace(/\s+/g, "");
  } finally {
    await pdf.destroy();
  }
}

// Submit a raw radio value from an earlier form through the current form's change handler.
async function replayRadioAnswer(page, field, answer) {
  const input = page.locator(`input[type="radio"][name="${field}"]:not(:checked)`).first();
  await input.evaluate((radio, value) => {
    const currentValue = radio.value;
    try {
      radio.value = value;
      radio.click();
    } finally {
      radio.value = currentValue;
    }
  }, answer);
}

// Reproduce a former client's retained answer without changing the calculator,
// results view, clipboard handler or print layout in the isolated browser.
async function retainExamAnswer(page, parents, answer) {
  await page.evaluate(async ({ parents, answer }) => {
    const asset = performance.getEntriesByType("resource").findLast(({ name }) =>
      /\/ORADS(?:\.jsx|-[\w-]+\.js)$/.test(new URL(name).pathname));
    if (!asset) throw new Error("Loaded O-RADS calculator module not found");
    const mod = await import(asset.name);
    const calculator = Object.values(mod).find((value) => value?.id === "orads");
    for (const id of parents) {
      const field = calculator.fields.find((item) => item.id === id);
      const reset = field.clearOnChange;
      field.clearOnChange = (vals, next) =>
        (typeof reset === "function" ? reset(vals, next) : reset).filter((key) => key !== answer);
    }
  }, { parents, answer });
}

/**
 * E2E Tests for ACR O-RADS Calculator
 * Ovarian-Adnexal Reporting and Data System for US and MRI
 *
 * O-RADS US Categories:
 * - 0: Incomplete evaluation
 * - 1: Normal ovary or premenopausal physiologic finding
 * - 2: Almost certainly benign (<1% malignancy)
 * - 3: Low risk (1% to <10% malignancy)
 * - 4: Intermediate risk (10% to <50% malignancy)
 * - 5: High risk (>=50% malignancy)
 *
 * O-RADS MRI Categories:
 * - 0: Incomplete examination
 * - 1: Normal ovaries or physiologic finding (PPV N/A)
 * - 2: Almost certainly benign (<0.5% PPV)
 * - 3: Low risk (~5% PPV)
 * - 4: Intermediate risk (~50% PPV)
 * - 5: High risk (~90% PPV)
 *
 * Sources:
 * - Andreotti RF, et al. Radiology. 2020 (O-RADS US)
 * - Thomassin-Naggara I, et al. Radiology. 2022 (O-RADS MRI)
 */

test.describe("ACR O-RADS Calculator", () => {
  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, "ACR O-RADS");
  });

  test.describe("Visual and UI Tests", () => {
    test("should display calculator with correct title and description", async ({
      page,
    }) => {
      await expect(page.getByTestId('calculator-title').first()).toContainText("ACR O-RADS");
      await expect(
        page.getByText("Ovarian-Adnexal Reporting and Data System").first(),
      ).toBeVisible();
    });

    test("should have modality selection for US and MRI", async ({ page }) => {
      await expect(page.getByText("Imaging Modality")).toBeVisible();
      await expect(page.locator('label[for="modality-us"]')).toBeVisible();
      await expect(page.locator('label[for="modality-mri"]')).toBeVisible();
    });

    test("should have study complete field", async ({ page }) => {
      await expect(page.getByText("Study Complete/Diagnostic")).toBeVisible();
    });

    test("should display info section with O-RADS explanation", async ({
      page,
    }) => {
      await expect(
        page.getByText("O-RADS (Ovarian-Adnexal Reporting and Data System)"),
      ).toBeVisible();
      await expect(
        page.getByText("ULTRASOUND (O-RADS US v2022)"),
      ).toBeVisible();
      await expect(page.getByTestId("calculator-info-text")).toContainText(
        "Category 1: Normal ovary or premenopausal physiologic finding",
      );
      await expect(page.getByText("MRI (O-RADS MRI):")).toBeVisible();
    });
  });

  test.describe("O-RADS US Category 0 - Incomplete", () => {
    test("should return Category 0 for incomplete US study", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-no"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 0 - Incomplete")).toBeVisible();
      await expect(
        page.locator("text=Additional imaging required"),
      ).toBeVisible();
    });
  });

  for (const first of ["us", "mri"]) {
    test(`requires a new completeness answer when switching away from a diagnostic ${first.toUpperCase()} exam and back from an incomplete exam`, async ({ page }) => {
      const other = first === "us" ? "mri" : "us";
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const result = page.getByRole("status", { name: "Calculator results" });
      const alert = page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert");
      await choose(`modality-${first}`);
      await choose("study_complete-yes");
      for (const [modality, complete] of [[other, "no"], [first, "yes"]]) {
        await choose(`modality-${modality}`);
        await expect(page.locator("#study_complete-yes")).not.toBeChecked();
        await expect(page.locator("#study_complete-no")).not.toBeChecked();
        await expect(page.locator(`input[name="${modality}_finding"]`)).toHaveCount(0);
        await calculate.click();
        await expect(alert).toContainText("Please select exam completeness.");
        await expect(result).not.toContainText(/O-RADS (?:US|MRI) [0-5] -/);
        await expect(page.getByRole("button", { name: "Copy results", exact: true })).toHaveCount(0);

        await choose(`study_complete-${complete}`);
        if (complete === "yes") {
          if (modality === "mri") await confirmMRIExam(page);
          await choose(modality === "mri" ? "mri_finding-no_lesion" : "us_finding-normal_ovary");
          await choose(modality === "mri" ? "peritoneal-mri_no_nodules_or_thickening" : "peritoneal-none");
        }
        await calculate.click();
        await expect(result).toContainText(`O-RADS ${modality.toUpperCase()} ${complete === "yes" ? "1 - Normal" : "0 - Incomplete"}`);
      }
    });
  }

  test.describe("O-RADS US Category 1 - Normal/Physiologic", () => {
    test("should return Category 1 for normal ovary", async ({ page }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      const normal = page.locator('label[for="us_finding-normal_ovary"]');
      await expect(normal).toHaveText("Visualized normal ovary, no focal lesion");
      await normal.click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 1 - Normal/Physiologic"),
      ).toBeVisible();
      await expect(page.getByText("Malignancy Risk: N/A")).toBeVisible();
      await expect(page.getByText(/No routine imaging follow-up for the normal or physiologic ovarian finding/)).toBeVisible();
    });

    test("US rejects stale physiologic findings after menopause and preserves a truly normal ovary", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const result = page.getByRole("status", { name: "Calculator results" });
      await choose("modality-us");
      await choose("study_complete-yes");
      await replayRadioAnswer(page, "us_finding", "normal");
      await choose("peritoneal-none");
      await calculate.click();
      const alert = page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert");
      await expect(alert).toContainText(/normal|physiologic/i);
      await expect(result).not.toContainText("O-RADS US 1 - Normal/Physiologic");

      await choose("us_menopausal-premenopausal");
      await choose("us_finding-physiologic_follicle");
      await page.locator("#us_size").fill("3");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(result).toContainText("O-RADS US 1 - Normal/Physiologic");
      await choose("us_menopausal-postmenopausal");
      await expect(page.locator("#us_finding-physiologic_follicle")).not.toBeChecked();
      await calculate.click();
      await expect(alert).toContainText("primary US finding");
      await expect(result).not.toContainText(/O-RADS US 1 -|No routine imaging follow-up/);

      await replayRadioAnswer(page, "us_finding", "normal_or_premenopausal_physiologic");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(alert).toContainText("Confirm a normal ovary");
      await choose("us_finding-physiologic_corpus_luteum");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(alert).toContainText("requires confirmed premenopause");

      await page.getByRole("radio", { name: "Visualized normal ovary, no focal lesion", exact: true }).check();
      await choose("peritoneal-none");
      await calculate.click();
      await expect(result).toContainText("O-RADS US 1 - Normal/Physiologic");
      await expect(result).toContainText("No focal ovarian lesion");
    });
  });

  test.describe("O-RADS US Category 2 - Almost Certainly Benign", () => {
    test("US hemorrhagic, dermoid and endometrioma recommendations follow the current menopausal history", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const result = page.getByRole("status", { name: "Calculator results" });
      const alert = page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert");
      const size = page.locator("#us_size");
      await choose("modality-us");
      await choose("study_complete-yes");
      await choose("us_menopausal-premenopausal");
      await choose("us_finding-typical_hemorrhagic_cyst");
      await size.fill("5.01");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(result).toContainText("Follow-up ultrasound in 2–3 months");
      await choose("us_menopausal-postmenopausal");
      await expect(page.getByRole("button", { name: "Copy Results" })).toHaveCount(0);
      await calculate.click();
      await expect(alert).toContainText("Confirm early postmenopause");
      await choose("us_postmenopause_timing-early_lt5");
      await calculate.click();
      await expect(result).toContainText("O-RADS US 2 - Almost Certainly Benign");
      await expect(result).toContainText("specialist ultrasound, or MRI");
      await size.fill("10");
      await choose("peritoneal-us_unexplained_ascites_or_nodules");
      await calculate.click();
      await expect(result).toContainText("O-RADS US 5 - High Risk");
      await choose("us_postmenopause_timing-late_ge5");
      await calculate.click();
      await expect(result).toContainText("O-RADS US 5 - High Risk");
      await expect(result).toContainText("Recharacterize");
      await expect(result).toContainText("Referral to gynecologic oncologist");

      await choose("us_finding-typical_endometrioma");
      await choose("us_inner_wall-smooth");
      await expect(page.locator("#us_postmenopause_timing-late_ge5")).toHaveCount(0);
      await expect(size).toHaveValue("");
      await size.fill("4");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(result).toContainText("initial postmenopausal exam");
      await expect(result).toContainText("ultrasound in 2–3 months");
      await expect(result).toContainText("follow-up ultrasound in 12 months");
      await choose("us_finding-typical_dermoid");
      await size.fill("3.00");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(result).toContainText("May consider follow-up ultrasound in 12 months");
      await expect(result).not.toContainText("2–3 months");
      await choose("us_finding-typical_hemorrhagic_cyst");
      await expect(page.locator("#us_postmenopause_timing-late_ge5")).not.toBeChecked();
      await choose("us_postmenopause_timing-unknown");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(alert).toContainText("recharacterize");
      await choose("modality-mri");
      await choose("modality-us");
      await choose("study_complete-yes");
      await expect(page.locator("#us_menopausal-postmenopausal")).not.toBeChecked();
      await expect(page.locator("#us_finding-typical_hemorrhagic_cyst")).not.toBeChecked();
    });

    test("should return Category 2 with no routine imaging for a 5 cm premenopausal simple cyst", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-simple_ovarian_cyst"]').click();
      await page.fill('input[id="us_size"]', "5");
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 2 - Almost Certainly Benign"),
      ).toBeVisible();
      await expect(page.getByText("Malignancy Risk: <1%")).toBeVisible();
      await expect(page.getByText(/No routine imaging follow-up/)).toBeVisible();
    });

    test("shows 12-month follow-up at 8 cm and clears it when size is removed", async ({ page }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-simple_ovarian_cyst"]').click();
      await page.locator('label[for="peritoneal-none"]').click();
      const size = page.getByRole("spinbutton", { name: "Lesion Size (cm)" });
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });

      await size.fill("8");
      await calculate.click();
      await expect(page.getByText("O-RADS US 2 - Almost Certainly Benign")).toBeVisible();
      await expect(page.getByText(/Follow-up ultrasound in 12 months/)).toBeVisible();
      await expect(page.getByRole("button", { name: "Copy Results" })).toBeVisible();

      await size.clear();
      await expect(page.getByRole("button", { name: "Copy Results" })).toHaveCount(0);
      await calculate.click();
      await expect(page.getByText(/Enter a positive lesion size/)).toBeVisible();
      await expect(page.getByText(/Follow-up ultrasound in 12 months/)).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Print Results" })).toHaveCount(0);
    });

    test("should return Category 2 with lesion-specific management for a typical benign ovarian lesion under 10 cm", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-typical_dermoid"]').click();
      await page.fill('input[id="us_size"]', "4");
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 2 - Almost Certainly Benign"),
      ).toBeVisible();
      await expect(page.getByText("Malignancy Risk: <1%")).toBeVisible();
      await expect(page.getByText(/If not surgically excised, follow-up ultrasound in 12 months/)).toBeVisible();
    });

    test("should return Category 2 for unilocular cyst with smooth wall", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-unilocular"]').click();
      await page.fill('input[id="us_size"]', "3");
      await page.locator('label[for="us_solid_component-none"]').click();
      await page.locator('label[for="us_inner_wall-smooth"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 2 - Almost Certainly Benign"),
      ).toBeVisible();
    });
  });

  test.describe("O-RADS US Category 3 - Low Risk", () => {
    test("should return Category 3 at the exact 10 cm simple cyst boundary", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-simple_ovarian_cyst"]').click();
      await page.fill('input[id="us_size"]', "10");
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 3 - Low Risk")).toBeVisible();
      await expect(page.getByText(/Malignancy Risk:.*1% to <10%/)).toBeVisible();
      await expect(page.getByText(/consider follow-up ultrasound within 6 months/)).toBeVisible();
    });

    test("distinguishes typical benign ovarian and extraovarian lesions at 10 cm", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-typical_endometrioma"]').click();
      await page.locator('label[for="us_inner_wall-smooth"]').click();
      const diameter = page.getByRole("spinbutton", { name: "Lesion Size (cm)" });
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      await diameter.fill("10");
      await page.locator('label[for="peritoneal-none"]').click();

      await calculate.click();
      await expect(page.locator("text=O-RADS US 3 - Low Risk")).toBeVisible();
      await expect(page.getByText("Malignancy Risk: 1% to <10%")).toBeVisible();
      await expect(page.getByText(/consider follow-up ultrasound within 6 months/)).toBeVisible();

      await page.locator('label[for="us_finding-simple_paraovarian"]').click();
      await expect(diameter).toHaveValue("");
      await expect(page.locator("#peritoneal-none")).not.toBeChecked();
      await diameter.fill("10");
      await page.locator('label[for="peritoneal-none"]').click();
      await calculate.click();
      await expect(page.getByText("O-RADS US 2 - Almost Certainly Benign")).toBeVisible();
      await expect(page.getByText(/Gynecologist evaluation as clinically needed/)).toBeVisible();

      await page.locator('label[for="peritoneal-us_unexplained_ascites_or_nodules"]').click();
      await calculate.click();
      await expect(page.getByText(/Clarify the peritoneal findings and consider other causes/)).toBeVisible();
      await expect(page.getByText("O-RADS US 5 - High Risk")).toHaveCount(0);
    });

    test("should return Category 3 for unilocular cyst with irregular wall", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-unilocular"]').click();
      await page.fill('input[id="us_size"]', "4");
      await page.locator('label[for="us_solid_component-none"]').click();
      await page.locator('label[for="us_inner_wall-irregular"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 3 - Low Risk")).toBeVisible();
      await expect(page.getByText("Malignancy Risk: 1% to <10%")).toBeVisible();
    });

    test("should return Category 3 for multilocular cyst with smooth walls, small size, low CS", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-multilocular_3_plus"]').click();
      await page.fill('input[id="us_size"]', "5");
      await page.locator('label[for="us_solid_component-none"]').click();
      await page.locator('label[for="us_inner_wall-smooth"]').click();
      await page.locator('label[for="us_color_score-2"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 3 - Low Risk")).toBeVisible();
      await expect(page.locator("text=If not surgically excised, consider follow-up ultrasound within 6 months")).toBeVisible();
    });

    test("should return Category 3 for solid smooth lesion with CS 1", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-solid_80_percent"]').click();
      await page.fill('input[id="us_size"]', "3");
      await page.locator('label[for="us_solid_contour-smooth"]').click();
      await page.locator('label[for="us_color_score-1"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 3 - Low Risk")).toBeVisible();
      await expect(page.locator("text=Specialist ultrasound or O-RADS MRI")).toBeVisible();
    });
  });

  test.describe("ACR US v2022 morphology and peritoneal findings", () => {
    test("reconciles a retained possible wall protrusion before simple cyst follow-up or physiologic reassurance", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Verifies clinical clipboard and printed results.");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const copy = page.getByRole("button", { name: "Copy results", exact: true });
      await choose("modality-us");
      await choose("study_complete-yes");
      await choose("us_menopausal-premenopausal");
      await retainExamAnswer(page, ["us_finding"], "us_inner_wall");
      for (const [finding, size, score] of [["simple_ovarian_cyst", "8", 2], ["physiologic_follicle", "2.9", 1]]) {
        await choose("us_finding-typical_endometrioma");
        await choose("us_inner_wall-other");
        await choose(`us_finding-${finding}`);
        await page.locator("#us_size").fill(size);
        await choose("peritoneal-none");
        await page.evaluate(() => navigator.clipboard.writeText("unchanged"));
        await calculate.click();
        await expect(page.getByRole("main").getByRole("alert")).toContainText("Clarify the recorded inner wall or septation");
        await expect(copy).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Print Results", exact: true })).toHaveCount(0);
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("unchanged");
        expect(await printedReportText(page)).not.toMatch(/O-RADSUS[12]-|[Ff]ollow-upultrasoundin12months|Noroutineimagingfollow-up/);

        await choose("us_inner_wall-smooth");
        await choose("peritoneal-none");
        await calculate.click();
        await copy.click();
        expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`O-RADS US ${score} -`);
      }
    });

    test("reconciles retained opposing Doppler answers before exporting bilocular surveillance", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Verifies clipboard and printed PDF.");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const copy = page.getByRole("button", { name: "Copy results", exact: true });
      await choose("modality-us");
      await choose("study_complete-yes");
      await choose("us_menopausal-premenopausal");
      await choose("us_finding-typical_hemorrhagic_cyst");
      await choose("us_color_score-4");
      await choose("us_flow_location-none");
      for (const field of ["us_color_score", "us_flow_location"]) {
        await retainExamAnswer(page, ["us_finding", "us_solid_component", "us_inner_wall"], field);
      }
      await choose("us_finding-bilocular");
      await choose("us_solid_component-none");
      await choose("us_inner_wall-smooth");
      await page.locator("#us_size").fill("8");
      await choose("peritoneal-none");
      await page.evaluate(() => navigator.clipboard.writeText("unchanged"));
      await calculate.click();
      await expect(page.getByRole("main").getByRole("alert")).toContainText("Both flow and no flow");
      await expect(copy).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Print Results", exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("unchanged");
      expect(await printedReportText(page)).not.toContain("Follow-upultrasoundin6months");
      await choose("us_flow_location-wall_peripheral");
      await choose("peritoneal-none");
      await calculate.click();
      await copy.click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Follow-up ultrasound in 6 months");
      expect(await printedReportText(page)).toContain("Follow-upultrasoundin6months");
    });

    test("separates smooth vascular septa in an endometrioma from an irregular bilocular septum", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Verifies clipboard and printed PDF.");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const copy = page.getByRole("button", { name: "Copy results", exact: true });
      const report = page.getByRole("status", { name: "Calculator results" });
      const alert = page.getByRole("main").getByRole("alert");
      await choose("modality-us");
      await choose("study_complete-yes");
      await choose("us_menopausal-premenopausal");
      await choose("us_finding-typical_endometrioma");
      await page.locator("#us_size").fill("4");
      await choose("us_color_score-3");
      await choose("us_flow_location-septa");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(alert).toContainText("all inner walls and septations are smooth");
      await choose("us_inner_wall-smooth");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(report).toContainText("O-RADS US 2");
      await copy.click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("follow-up ultrasound in 12 months");
      await choose("us_inner_wall-irregular");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(alert).toContainText("locule count and solid component status");
      await expect(copy).toHaveCount(0);
      expect(await printedReportText(page)).not.toContain("follow-upultrasoundin12months");
      await choose("us_finding-bilocular");
      await expect(page.locator("#us_solid_component-none")).not.toBeChecked();
      await choose("us_solid_component-none");
      await choose("us_inner_wall-irregular");
      await page.locator("#us_size").fill("4");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(report).toContainText("O-RADS US 4");
      await copy.click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("gynecologic oncology consultation");
      expect(await printedReportText(page)).toContain("gynecologiconcologyconsultation");
    });

    test("requires a specific pattern before reporting a classic extraovarian lesion", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const report = page.getByRole("status", { name: "Calculator results" });
      const alert = page.getByRole("main").getByRole("alert");
      await choose("modality-us");
      await choose("study_complete-yes");
      await replayRadioAnswer(page, "us_finding", "classic_extraovarian");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(alert).toContainText("specific extraovarian pattern");
      await choose("us_finding-extraovarian_other");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(alert).toContainText("atypical or uncertain pattern");
      for (const pattern of ["simple_paraovarian", "peritoneal_inclusion", "hydrosalpinx"]) {
        await choose(`us_finding-${pattern}`);
        await choose("peritoneal-none");
        await calculate.click();
        await expect(report).toContainText("O-RADS US 2");
      }
    });

    test("corpus luteum exports require circumferential flow and typical size", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Verifies the real clipboard and print layout.");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const copy = page.getByRole("button", { name: "Copy results", exact: true });
      const report = page.getByRole("status", { name: "Calculator results" });
      const alert = page.getByRole("main").getByRole("alert");
      await choose("modality-us");
      await choose("study_complete-yes");
      await choose("us_menopausal-premenopausal");
      await choose("us_finding-physiologic_corpus_luteum");
      await choose("us_color_score-2");
      await choose("us_flow_location-wall_peripheral");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(alert).toContainText("positive lesion size");
      await page.locator("#us_size").fill("2.9");
      await page.evaluate(() => navigator.clipboard.writeText("unchanged"));
      await calculate.click();
      await expect(alert).toContainText("Confirm circumferential peripheral flow");
      await expect(copy).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Print Results", exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("unchanged");
      expect(await printedReportText(page)).not.toContain("Noroutineimagingfollow-upforthe");
      await choose("us_flow_location-circumferential_peripheral");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(report).toContainText("O-RADS US 1");
      await copy.click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("circumferential peripheral flow on color or power Doppler and no internal flow");
      expect(await printedReportText(page)).toContain("circumferentialperipheralflowoncolororpowerDopplerandnointernalflow");
      await page.locator("#us_size").fill("3");
      await calculate.click();
      await expect(report).toContainText("O-RADS US 1");
      await copy.click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Physiologic corpus luteum");
      await page.evaluate(() => navigator.clipboard.writeText("unchanged"));
      await page.locator("#us_size").fill("12");
      for (const legacy of [false, true]) {
        if (legacy) {
          await retainExamAnswer(page, ["us_finding"], "us_size");
          await replayRadioAnswer(page, "us_finding", "normal");
          await choose("peritoneal-none");
        }
        await calculate.click();
        await expect(alert).toContainText(legacy ? "combined normal or physiologic answer" : "slightly larger");
        await expect(copy).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Print Results", exact: true })).toHaveCount(0);
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("unchanged");
        expect(await printedReportText(page)).not.toContain("Noroutineimagingfollow-upforthe");
      }
    });

    test("both combined normal answers without a measurement require reselection before export", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Verifies the real clipboard and print layout.");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const copy = page.getByRole("button", { name: "Copy results", exact: true });
      const alert = page.getByRole("main").getByRole("alert");
      await choose("modality-us");
      await choose("study_complete-yes");
      await choose("us_menopausal-premenopausal");
      await page.evaluate(() => navigator.clipboard.writeText("unchanged"));
      for (const legacy of ["normal", "normal_or_premenopausal_physiologic"]) {
        await replayRadioAnswer(page, "us_finding", legacy);
        for (const peritoneal of ["none", "us_unexplained_ascites_or_nodules"]) {
          await choose(`peritoneal-${peritoneal}`);
          await calculate.click();
          await expect(alert).toContainText("combined normal or physiologic answer");
          if (peritoneal !== "none") await expect(alert).toContainText("Ascites or peritoneal nodules are present.");
          await expect(copy).toHaveCount(0);
          await expect(page.getByRole("button", { name: "Print Results", exact: true })).toHaveCount(0);
          expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("unchanged");
          expect(await printedReportText(page)).not.toContain("Noroutineimagingfollow-upforthe");
        }
      }
      await choose("us_finding-normal_ovary");
      await choose("peritoneal-none");
      await calculate.click();
      await copy.click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("No focal ovarian lesion");
    });

    test("locates retained color flow before exporting classic ovarian surveillance", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Verifies the real clipboard and print layout.");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const copy = page.getByRole("button", { name: "Copy results", exact: true });
      const report = page.getByRole("status", { name: "Calculator results" });
      const alert = page.getByRole("main").getByRole("alert");
      await choose("modality-us");
      await choose("study_complete-yes");
      await choose("us_menopausal-premenopausal");
      await choose("us_finding-bilocular");
      await choose("us_solid_component-solid");
      await choose("us_color_score-4");
      await retainExamAnswer(page, ["us_finding"], "us_color_score");
      await choose("us_finding-typical_hemorrhagic_cyst");
      await page.locator("#us_size").fill("8");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(alert).toContainText("Confirm the Doppler flow location");
      await expect(copy).toHaveCount(0);
      expect(await printedReportText(page)).not.toContain("Follow-upultrasoundin2–3months");
      await choose("us_flow_location-wall_peripheral");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(report).toContainText("Follow-up ultrasound in 2–3 months");
      await copy.click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Follow-up ultrasound in 2–3 months");
      await choose("us_color_score-1");
      await expect(page.locator("#us_flow_location-wall_peripheral")).not.toBeChecked();
      await choose("us_flow_location-internal");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(alert).toContainText("Both flow and no flow");
      await expect(copy).toHaveCount(0);
      await choose("us_finding-typical_dermoid");
      await expect(page.locator("#us_flow_location-internal")).not.toBeChecked();
      await page.locator("#us_size").fill("4");
      await choose("us_color_score-3");
      await choose("us_flow_location-septa");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(report).toContainText("O-RADS US 2");
      expect(await printedReportText(page)).toContain("follow-upultrasoundin12months");
    });

    test("exports a crossed bilocular and solid-lesion record only when both support US 5", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Uses Chromium clipboard and printed PDF.");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const copy = page.getByRole("button", { name: "Copy results", exact: true });
      const print = page.getByRole("button", { name: "Print Results", exact: true });
      const report = page.getByRole("status", { name: "Calculator results" });
      const alert = page.getByRole("main").getByRole("alert");
      await choose("modality-us");
      await choose("study_complete-yes");
      await choose("us_finding-bilocular");
      await choose("us_solid_component-solid");
      await choose("us_color_score-1");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(report).toContainText("O-RADS US 4");
      await expect(report).toContainText("gynecologic oncology consultation");

      await choose("us_finding-solid_80_percent");
      await choose("us_solid_contour-irregular");
      await retainExamAnswer(page, ["us_finding"], "us_solid_contour");
      await choose("us_finding-bilocular");
      await choose("us_solid_component-solid");
      await page.evaluate(() => navigator.clipboard.writeText("previous clipboard"));
      for (const cs of [1, 2, 3, 4]) {
        await choose(`us_color_score-${cs}`);
        await choose("peritoneal-none");
        await calculate.click();
        const pdf = await printedReportText(page);
        if (cs <= 2) {
          await expect(alert).toContainText("Reconcile the primary lesion type");
          await expect(copy).toHaveCount(0);
          await expect(print).toHaveCount(0);
          expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("previous clipboard");
          expect(pdf).not.toContain("gynecologiconcologyconsultation");
          continue;
        }
        await expect(report).toContainText("O-RADS US 5");
        await expect(report).toContainText("Reconcile the primary lesion type");
        await copy.click();
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        for (const line of ["Referral to gynecologic oncologist", "Imaging per gynecologic oncology protocol", "Reconcile the primary lesion type"]) {
          expect(copied).toContain(line);
          expect(pdf).toContain(line.replaceAll(" ", ""));
        }
      }
    });

    for (const [finding, size] of [["unilocular", "8"], ["bilocular", "9.99"]]) {
      for (const contour of ["", "smooth", "irregular"]) {
        test(`a retained irregular wall on a ${size} cm ${finding} cyst with ${contour || "no"} solid contour needs a confirmed component answer`, async ({ page, context, browserName }) => {
          test.skip(browserName !== "chromium", "Verifies the system clipboard and printed clinical report.");
          await context.grantPermissions(["clipboard-read", "clipboard-write"]);
          const choose = (id) => page.locator(`label[for="${id}"]`).click();
          const calc = page.getByRole("button", { name: "Calculate", exact: true });
          const copy = page.getByRole("button", { name: "Copy results", exact: true });
          const alert = page.getByRole("main").getByRole("alert");
          await choose("modality-us");
          await choose("study_complete-yes");
          await choose("us_menopausal-premenopausal");
          if (contour) {
            await choose("us_finding-solid_80_percent");
            await choose(`us_solid_contour-${contour}`);
            await retainExamAnswer(page, ["us_finding"], "us_solid_contour");
          }
          await choose("us_finding-typical_endometrioma");
          await choose("us_inner_wall-irregular");
          await retainExamAnswer(page, ["us_finding"], "us_inner_wall");
          await choose(`us_finding-${finding}`);
          await page.locator("#us_size").fill(size);
          await choose("peritoneal-us_unexplained_ascites_or_nodules");
          await expect(page.locator("#us_solid_component-none")).not.toBeChecked();
          await expect(page.locator("#us_inner_wall-irregular")).toHaveCount(0);
          await page.evaluate(() => navigator.clipboard.writeText("unchanged"));
          await calc.click();
          await expect(alert).toContainText("Ascites or peritoneal nodules are present");
          await expect(alert).toContainText(/solid component/i);
          await expect(copy).toHaveCount(0);
          await expect(page.getByRole("button", { name: "Print Results", exact: true })).toHaveCount(0);
          expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("unchanged");
          const deferred = await printedReportText(page);
          expect(deferred).toContain("Ascitesorperitonealnodulesarepresent");
          expect(deferred).not.toMatch(/O-RADSUS[1-5]-|Referraltogynecologiconcologist/);

          await choose("us_solid_component-none");
          await expect(page.locator("#us_inner_wall-irregular")).not.toBeChecked();
          await choose("us_inner_wall-smooth");
          await choose("peritoneal-us_unexplained_ascites_or_nodules");
          await calc.click();
          await expect(alert).toContainText("Ascites or peritoneal nodules are present");
          await expect(copy).toHaveCount(0);
          if (!contour) {
            await choose("peritoneal-none");
            await calc.click();
            await expect(page.getByRole("status", { name: "Calculator results" })).toContainText("O-RADS US 2");
          }
          await choose("us_inner_wall-irregular");
          await choose("peritoneal-us_unexplained_ascites_or_nodules");
          await calc.click();
          await copy.click();
          const confirmed = await page.evaluate(() => navigator.clipboard.readText());
          expect(confirmed).toContain("O-RADS US 5");
          expect(confirmed).toContain("Referral to gynecologic oncologist");
          expect(confirmed).toContain("Imaging per gynecologic oncology protocol");
          expect(await printedReportText(page)).toContain("Referraltogynecologiconcologist");
        });
      }
    }

    test("reconciles a retained solid-lesion outer contour with a cyst lacking solid tissue", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Uses Chromium clipboard and printed PDF.");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const copy = page.getByRole("button", { name: "Copy results", exact: true });
      const report = page.getByRole("status", { name: "Calculator results" });
      await choose("modality-us");
      await choose("study_complete-yes");
      await choose("us_menopausal-premenopausal");
      await choose("us_finding-solid_80_percent");
      await choose("us_solid_contour-irregular");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(report).toContainText("O-RADS US 5");
      await retainExamAnswer(page, ["us_finding"], "us_solid_contour");
      await choose("us_finding-bilocular");
      await choose("us_solid_component-none");
      await choose("us_inner_wall-smooth");
      await page.locator("#us_size").fill("2.8");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(page.getByRole("main").getByRole("alert")).toContainText("Reconcile the primary lesion type");
      await expect(copy).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Print Results", exact: true })).toHaveCount(0);
      expect(await printedReportText(page)).not.toContain("Noroutineimagingfollow-up");

      await page.locator("#us_size").fill("10");
      await choose("peritoneal-us_unexplained_ascites_or_nodules");
      await calculate.click();
      await expect(report).toContainText("O-RADS US 5");
      await expect(report).toContainText("Reconcile the primary lesion type");
      await copy.click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Imaging per gynecologic oncology protocol");
      expect(await printedReportText(page)).toContain("Reconcile the primary lesion type".replaceAll(" ", ""));
    });

    test("retains US 5 and a neutral lesion description when both menopause histories warrant oncology care", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Verifies the clinical clipboard and printed PDF.");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const copy = page.getByRole("button", { name: "Copy results", exact: true });
      const report = page.getByRole("status", { name: "Calculator results" });
      await choose("modality-us");
      await choose("study_complete-yes");
      await choose("us_menopausal-premenopausal");
      await choose("us_finding-typical_hemorrhagic_cyst");
      await page.locator("#us_size").fill("10");
      await choose("peritoneal-us_unexplained_ascites_or_nodules");
      await calculate.click();
      await expect(report).toContainText("O-RADS US 5");
      await expect(report).toContainText("Typical hemorrhagic cyst 10 cm");

      await choose("us_menopausal-postmenopausal");
      await choose("us_postmenopause_timing-late_ge5");
      await calculate.click();
      await expect(report).toContainText("O-RADS US 5");
      await expect(report).toContainText("Ovarian lesion 10 cm");
      await expect(report).toContainText("Recharacterize the lesion");
      await retainExamAnswer(page, ["us_menopausal"], "us_postmenopause_timing");
      await choose("us_menopausal-premenopausal");
      await calculate.click();
      await copy.click();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      for (const text of ["O-RADS US 5", "Ovarian lesion 10 cm", "≥50%", "Referral to gynecologic oncologist",
        "Imaging per gynecologic oncology protocol", "Reconfirm menopausal status", "Recharacterize the lesion"]) {
        expect(copied).toContain(text);
      }
      expect(copied).not.toContain("Typical hemorrhagic cyst 10 cm");
      const printed = await printedReportText(page);
      expect(printed).toContain("Ovarianlesion10cm");
      expect(printed).toContain("Referraltogynecologiconcologist");
      expect(printed).toContain("Imagingpergynecologiconcologyprotocol");
      expect(printed).toContain("Reconfirmmenopausalstatus");
      expect(printed).toContain("Recharacterizethelesion");
      expect(printed).not.toContain("Typicalhemorrhagiccyst10cm");

      await page.locator("#us_size").fill("9.99");
      await choose("us_color_score-4");
      await choose("us_flow_location-none");
      await choose("peritoneal-us_unexplained_ascites_or_nodules");
      await calculate.click();
      const alert = page.getByRole("main").getByRole("alert");
      await expect(alert).toContainText("Ascites or peritoneal nodules are present");
      await expect(alert).toContainText("Reconfirm menopausal status");
      await expect(alert).toContainText("Both flow and no flow");
      await expect(copy).toHaveCount(0);
      expect(await printedReportText(page)).not.toMatch(/O-RADSUS5-HighRisk|Referraltogynecologiconcologist/);
    });

    test("reports recorded peritoneal findings separately from ultrasound completeness", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Verifies the clinical clipboard and printed PDF.");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const copy = page.getByRole("button", { name: "Copy results", exact: true });
      const alert = page.getByRole("main").getByRole("alert");
      await choose("modality-us");
      for (const [choice, observation] of [
        ["us_unexplained_ascites_or_nodules", "Ascites or peritoneal nodules are present"],
        ["other_cause", "confirmed separate cause"],
      ]) {
        await choose(`peritoneal-${choice}`);
        await calculate.click();
        await expect(alert).toContainText("select exam completeness");
        await expect(alert).toContainText(observation);
        await expect(copy).toHaveCount(0);
      }
      await choose("study_complete-no");
      await expect(page.locator("#peritoneal-other_cause")).toBeChecked();
      for (const [choice, observation] of [
        ["other_cause", "confirmed separate cause"],
        ["us_unexplained_ascites_or_nodules", "Ascites or peritoneal nodules are present"],
        ["mri_nodules_or_thickening", "Reconfirm the peritoneal findings using the current US criteria"],
      ]) {
        if (choice === "mri_nodules_or_thickening") await replayRadioAnswer(page, "peritoneal", choice);
        else await choose(`peritoneal-${choice}`);
        await calculate.click();
        await copy.click();
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        expect(copied).toContain("O-RADS US 0 - Incomplete");
        expect(copied).toContain(observation);
        expect(copied).toContain("Additional imaging required");
        expect(copied).not.toMatch(/Malignancy Risk|Referral to gynecologic oncologist/);
        const printed = await printedReportText(page);
        expect(printed).toContain(observation.replaceAll(" ", ""));
        expect(printed).not.toContain("Referraltogynecologiconcologist");
      }
    });

    test("conflicting menopause withholds the 3 cm cyst follow-up from the report, clipboard and printed page", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "This test exercises the real clipboard and printed PDF.");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const copy = page.getByRole("button", { name: "Copy results", exact: true });
      const print = page.getByRole("button", { name: "Print Results", exact: true });
      const report = page.getByRole("status", { name: "Calculator results" });
      const alert = page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert");
      const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
      await choose("modality-us");
      await choose("study_complete-yes");
      await choose("us_menopausal-postmenopausal");
      await choose("us_finding-typical_hemorrhagic_cyst");
      await choose("us_postmenopause_timing-late_ge5");
      await retainExamAnswer(page, ["us_finding", "us_menopausal"], "us_postmenopause_timing");

      for (const finding of ["unilocular", "bilocular"]) {
        await choose("us_menopausal-postmenopausal");
        await choose(`us_finding-${finding}`);
        await choose("us_solid_component-none");
        await choose("us_inner_wall-smooth");
        await page.locator("#us_size").fill("3.00");
        await choose("peritoneal-none");
        await calculate.click();
        await expect(report).toContainText("Follow-up ultrasound in 12 months");
        await expect(print).toBeVisible();
        await choose("us_menopausal-premenopausal");
        await page.evaluate(() => navigator.clipboard.writeText("previous clipboard"));
        await calculate.click();
        await expect(alert).toContainText("Reconfirm menopausal status");
        await expect(report).not.toContainText(/No routine imaging follow-up|Follow-up ultrasound in 12 months/);
        await expect(copy).toHaveCount(0);
        await expect(print).toHaveCount(0);
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("previous clipboard");
        const pdf = await getDocument({ data: new Uint8Array(await page.pdf()), useSystemFonts: true }).promise;
        try {
          const parts = [];
          for (let n = 1; n <= pdf.numPages; n++) {
            const { items } = await (await pdf.getPage(n)).getTextContent();
            parts.push(...items.map(({ str }) => str));
          }
          const printed = parts.join("").replace(/\s+/g, "");
          expect(printed).toContain("Reconfirmmenopausalstatus");
          expect(printed).not.toMatch(/Noroutineimagingfollow-up|Follow-upultrasoundin12months|O-RADSUS2-AlmostCertainlyBenign/i);
        } finally {
          await pdf.destroy();
        }
        await page.locator("#us_size").fill("3.01");
        await calculate.click();
        await expect(report).toContainText("Follow-up ultrasound in 6 months");
        await copy.click();
        expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Follow-up ultrasound in 6 months");
      }
    });

    test("qualifying US peritoneal findings determine US 5 when every remaining descriptor gives the same final score", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const result = page.getByRole("status", { name: "Calculator results" });
      const alert = page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert");
      const qualifying = page.getByRole("radio", { name: "Ascites or peritoneal nodules with no other identified cause", exact: true });
      await choose("modality-us");
      await choose("study_complete-yes");
      await choose("us_finding-simple_ovarian_cyst");
      await page.locator("#us_size").fill("5.00");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(alert).toContainText("menopausal status");
      await qualifying.check();
      await calculate.click();
      await expect(alert).toContainText("consider other causes");
      await expect(alert).not.toContainText("menopausal status");
      await page.locator("#us_size").fill("5.01");
      await choose("peritoneal-other_cause");
      await calculate.click();
      await expect(result).toContainText("O-RADS US 2 - Almost Certainly Benign");
      await expect(result).toContainText("Follow-up ultrasound in 12 months");
      await expect(result).toContainText("confirmed separate cause");
      await page.locator("#us_size").fill("9.99");
      await qualifying.check();
      await calculate.click();
      await expect(alert).toContainText("Ascites or peritoneal nodules are present.");
      await expect(alert).toContainText("consider other causes");
      await expect(alert).not.toContainText("menopausal status");
      await expect(result).not.toContainText("O-RADS US 5");
      for (const size of ["10.00", "10.01"]) {
        await page.locator("#us_size").fill(size);
        await calculate.click();
        await expect(result).toContainText("O-RADS US 5 - High Risk");
        await expect(result).toContainText("Referral to gynecologic oncologist. Imaging per gynecologic oncology protocol.");
      }
      await choose("peritoneal-none");
      await calculate.click();
      await expect(result).toContainText("O-RADS US 3 - Low Risk");

      await choose("us_finding-bilocular");
      await page.locator("#us_size").fill("8");
      await expect(page.locator("#us_inner_wall-irregular")).toHaveCount(0);
      await qualifying.check();
      await calculate.click();
      await expect(alert).toContainText("Ascites or peritoneal nodules are present.");
      await expect(alert).toContainText("characterize the solid component");
      await expect(result).not.toContainText("O-RADS US 5");
      await choose("us_solid_component-solid");
      await qualifying.check();
      await calculate.click();
      await expect(result).toContainText("O-RADS US 5 - High Risk");
      await expect(result).toContainText("Referral to gynecologic oncologist. Imaging per gynecologic oncology protocol.");
      await expect(result).not.toContainText("independently");
      await choose("peritoneal-uncertain");
      await calculate.click();
      await expect(alert).toContainText("Doppler color score");
      await expect(result).not.toContainText("O-RADS US 5");
      await choose("us_color_score-3");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(result).toContainText("O-RADS US 5 - High Risk");
    });

    for (const status of ["premenopausal", "postmenopausal"]) {
      test(`smooth non-simple unilocular cyst at 9.99, 10.00 and 10.01 cm, ${status}`, async ({ page }) => {
        const choose = (id) => page.locator(`label[for="${id}"]`).click();
        const calculate = page.getByRole("button", { name: "Calculate", exact: true });
        await choose("modality-us");
        await choose("study_complete-yes");
        await choose(`us_menopausal-${status}`);
        await choose("us_finding-unilocular");
        await choose("us_solid_component-none");
        await choose("us_inner_wall-smooth");
        for (const diameter of ["9.99", "10.00", "10.01"]) {
          const under10 = diameter === "9.99";
          await page.getByRole("spinbutton", { name: "Lesion Size (cm)" }).fill(diameter);
          await choose("peritoneal-none");
          await calculate.click();
          await expect(page.getByText(under10 ? "O-RADS US 2 - Almost Certainly Benign" : "O-RADS US 3 - Low Risk")).toBeVisible();
          await expect(page.getByText(under10 ? /Follow-up ultrasound in 6 months/ : /If not surgically excised, consider follow-up ultrasound within 6 months/)).toBeVisible();

          await choose("peritoneal-us_unexplained_ascites_or_nodules");
          await calculate.click();
          if (under10) {
            await expect(page.getByText(/Clarify the peritoneal findings and consider other causes/)).toBeVisible();
            await expect(page.getByText(/Follow-up ultrasound in 6 months/)).toHaveCount(0);
            await expect(page.getByText("O-RADS US 5 - High Risk")).toHaveCount(0);
          } else {
            await expect(page.getByText("O-RADS US 5 - High Risk")).toBeVisible();
            await expect(page.getByText(/Referral to gynecologic oncologist/)).toBeVisible();
          }
        }
      });
    }

    test("distinguishes a two-locule cyst from three or more locules and clears hidden Doppler", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      await choose("modality-us");
      await choose("study_complete-yes");
      await choose("us_finding-multilocular_3_plus");
      await choose("us_solid_component-none");
      await choose("us_inner_wall-smooth");
      await page.locator("#us_size").fill("8");
      await choose("us_color_score-1");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(page.getByText("O-RADS US 3 - Low Risk")).toBeVisible();

      await choose("us_finding-bilocular");
      await choose("us_solid_component-none");
      await choose("us_inner_wall-smooth");
      await expect(page.locator("#us_color_score-1")).toHaveCount(0);
      await page.locator("#us_size").fill("8");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(page.getByText("O-RADS US 2 - Almost Certainly Benign")).toBeVisible();
      await expect(page.getByText(/Follow-up ultrasound in 6 months/)).toBeVisible();
      await choose("peritoneal-us_unexplained_ascites_or_nodules");
      await calculate.click();
      await expect(page.getByText(/consider other causes/)).toBeVisible();

      await page.locator("#us_size").fill("10");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(page.getByText("O-RADS US 3 - Low Risk")).toBeVisible();
      await expect(page.getByText(/If not surgically excised, consider follow-up ultrasound within 6 months/)).toBeVisible();

      await choose("us_inner_wall-irregular");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(page.getByText("O-RADS US 4 - Intermediate Risk")).toBeVisible();
      await choose("us_solid_component-solid");
      await choose("us_color_score-2");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(page.getByText("O-RADS US 4 - Intermediate Risk")).toBeVisible();
      await choose("us_color_score-3");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(page.getByText("O-RADS US 5 - High Risk")).toBeVisible();
    });

    test("US 4 from an irregular bilocular septum is preserved when ascites has a confirmed separate cause", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const result = page.getByRole("status", { name: "Calculator results" });
      await choose("modality-us");
      await choose("study_complete-yes");
      await choose("us_finding-bilocular");
      await choose("us_solid_component-none");
      await choose("us_inner_wall-irregular");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(result).toContainText("O-RADS US 4 - Intermediate Risk");
      await expect(result).toContainText("gynecologic oncology consultation");

      await page.getByRole("radio", { name: "Ascites or peritoneal nodules with a confirmed separate cause", exact: true }).check();
      await calculate.click();
      await expect(result).toContainText("O-RADS US 4 - Intermediate Risk");
      await expect(result).toContainText("gynecologic oncology consultation");
      await expect(result).toContainText(/Peritoneal findings:.*confirmed separate cause/);
      await expect(result).toContainText(/adnexal assessment is based on morphology/i);
      await expect(result).not.toContainText("Imaging per gynecologic oncology protocol.");

      await choose("peritoneal-us_unexplained_ascites_or_nodules");
      await calculate.click();
      await expect(result).toContainText("O-RADS US 5 - High Risk");
      await expect(result).toContainText("Referral to gynecologic oncologist. Imaging per gynecologic oncology protocol.");
      await expect(result).not.toContainText("confirmed separate cause");

      await choose("peritoneal-uncertain");
      await calculate.click();
      await expect(page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert")).toContainText("Clarify the peritoneal findings");
      await expect(page.getByText(/O-RADS US [45] - /)).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Copy results", exact: true })).toHaveCount(0);

      await choose("peritoneal-other_cause");
      await choose("modality-mri");
      await choose("study_complete-yes");
      await choose("mri_finding-no_lesion");
      await expect(page.locator("#peritoneal-other_cause")).toHaveCount(0);
      await expect(page.locator("#peritoneal-mri_no_nodules_or_thickening")).not.toBeChecked();
    });

    for (const route of ["qualifying peritoneal finding", "solid component with CS 3"]) {
      test(`US 5 clinical and imaging management survive copy and PDF for ${route}`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "This export check uses Chromium PDF generation and clipboard permissions.");
        const choose = (id) => page.locator(`label[for="${id}"]`).click();
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        await choose("modality-us");
        await choose("study_complete-yes");
        await choose("us_finding-bilocular");
        if (route === "qualifying peritoneal finding") {
          await choose("us_solid_component-none");
          await choose("us_inner_wall-smooth");
          await page.locator("#us_size").fill("10");
          await choose("peritoneal-us_unexplained_ascites_or_nodules");
        } else {
          await choose("us_solid_component-solid");
          await choose("us_color_score-3");
          await choose("peritoneal-none");
        }
        await page.getByRole("button", { name: "Calculate", exact: true }).click();
        const guidance = "Referral to gynecologic oncologist. Imaging per gynecologic oncology protocol.";
        const results = page.getByRole("status", { name: "Calculator results" });
        await expect(results).toContainText("O-RADS US 5 - High Risk");
        await expect(results).toContainText(guidance);
        await page.getByRole("button", { name: "Copy results", exact: true }).click();
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        expect(copied).toContain(guidance);

        const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
        const pdf = await getDocument({ data: new Uint8Array(await page.pdf()), useSystemFonts: true }).promise;
        try {
          const text = [];
          for (let number = 1; number <= pdf.numPages; number++) {
            const printed = await pdf.getPage(number);
            const { items } = await printed.getTextContent();
            text.push(...items.map((item) => item.str));
          }
          // Chromium can split a word into multiple PDF font runs.
          const report = text.join("").replace(/\s+/g, "");
          expect(report).toContain("O-RADSUS5-HighRisk");
          expect(report).toContain(guidance.replace(/\s+/g, ""));
        } finally {
          await pdf.destroy();
        }
      });
    }

    test("clears morphology when switching between unilocular, multilocular, and solid lesions", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      await choose("modality-us");
      await choose("study_complete-yes");
      await choose("us_finding-unilocular");
      await choose("us_solid_component-nonpapillary");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(page.getByText("O-RADS US 4 - Intermediate Risk")).toBeVisible();

      await choose("us_finding-multilocular_3_plus");
      await expect(page.locator("#us_solid_component-solid")).not.toBeChecked();
      await choose("us_solid_component-solid");
      await choose("peritoneal-us_unexplained_ascites_or_nodules");
      await calculate.click();
      await expect(page.getByText("O-RADS US 5 - High Risk")).toBeVisible();
      await expect(page.getByText(/Peritoneal disease with a qualifying adnexal lesion/)).toBeVisible();
      await choose("us_color_score-3");
      await choose("peritoneal-us_unexplained_ascites_or_nodules");
      await calculate.click();
      await expect(page.getByText("O-RADS US 5 - High Risk")).toBeVisible();
      await expect(page.getByText(/Present. The lesion independently meets US 5 criteria/)).toBeVisible();

      await choose("us_finding-solid_80_percent");
      await choose("us_solid_contour-smooth");
      await expect(page.locator("#us_color_score-3")).not.toBeChecked();
      await choose("us_color_score-3");
      await choose("peritoneal-none");
      await calculate.click();
      await expect(page.getByText(/select whether broad or diffuse acoustic shadowing is present/)).toBeVisible();
      await choose("us_shadowing-broad_diffuse");
      await calculate.click();
      await expect(page.getByText("O-RADS US 3 - Low Risk")).toBeVisible();
      await choose("us_shadowing-no");
      await calculate.click();
      await expect(page.getByText("O-RADS US 4 - Intermediate Risk")).toBeVisible();
    });
  });

  test.describe("O-RADS US Category 4 - Intermediate Risk", () => {
    test("should return Category 4 for unilocular cyst with 1-3 papillary projections", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-unilocular"]').click();
      await page.fill('input[id="us_size"]', "5");
      await page
        .locator('label[for="us_solid_component-papillary_1_3"]')
        .click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 4 - Intermediate Risk"),
      ).toBeVisible();
      await expect(page.getByText("Malignancy Risk: 10% to <50%")).toBeVisible();
      await expect(
        page.locator("text=gynecologic oncology consultation"),
      ).toBeVisible();
    });

    test("should return Category 4 for multilocular with irregular wall", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-multilocular_3_plus"]').click();
      await page.fill('input[id="us_size"]', "5");
      await page.locator('label[for="us_solid_component-none"]').click();
      await page.locator('label[for="us_inner_wall-irregular"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 4 - Intermediate Risk"),
      ).toBeVisible();
      await expect(page.getByText("Malignancy Risk: 10% to <50%")).toBeVisible();
    });

    test("should return Category 4 for multilocular with solid component and low CS", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-multilocular_3_plus"]').click();
      await page.fill('input[id="us_size"]', "5");
      await page.locator('label[for="us_solid_component-solid"]').click();
      await page.locator('label[for="us_color_score-2"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 4 - Intermediate Risk"),
      ).toBeVisible();
    });

    test("should return Category 4 for solid smooth lesion with CS 2-3", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-solid_80_percent"]').click();
      await page.fill('input[id="us_size"]', "3");
      await page.locator('label[for="us_solid_contour-smooth"]').click();
      await page.locator('label[for="us_color_score-3"]').click();
      await page.locator('label[for="us_shadowing-no"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 4 - Intermediate Risk"),
      ).toBeVisible();
      await expect(
        page.locator("text=Imaging options include specialist ultrasound"),
      ).toBeVisible();
    });
  });

  test.describe("O-RADS US Category 5 - High Risk", () => {
    test("should return Category 5 for unilocular with >=4 papillary projections", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-unilocular"]').click();
      await page.fill('input[id="us_size"]', "5");
      await page
        .locator('label[for="us_solid_component-papillary_4_plus"]')
        .click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 5 - High Risk")).toBeVisible();
      await expect(page.getByText(/Malignancy Risk:.*50%/)).toBeVisible();
      await expect(
        page.locator("text=Referral to gynecologic oncologist"),
      ).toBeVisible();
    });

    test("should return Category 5 for multilocular with solid component and high CS", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-multilocular_3_plus"]').click();
      await page.fill('input[id="us_size"]', "5");
      await page.locator('label[for="us_solid_component-solid"]').click();
      await page.locator('label[for="us_color_score-3"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 5 - High Risk")).toBeVisible();
    });

    test("should return Category 5 for solid lesion with irregular contour", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-solid_80_percent"]').click();
      await page.fill('input[id="us_size"]', "3");
      await page.locator('label[for="us_solid_contour-irregular"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 5 - High Risk")).toBeVisible();
      await expect(
        page.locator("text=Referral to gynecologic oncologist"),
      ).toBeVisible();

      await page.locator('label[for="peritoneal-uncertain"]').click();
      await page.getByRole("button", { name: "Calculate", exact: true }).click();
      await expect(page.getByText("O-RADS US 5 - High Risk")).toBeVisible();
      await expect(page.getByText("Referral to gynecologic oncologist")).toBeVisible();
      await expect(page.getByText(/Uncertain. The lesion independently/)).toBeVisible();
    });

    test("should return Category 5 for solid smooth lesion with CS 4", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-solid_80_percent"]').click();
      await page.fill('input[id="us_size"]', "3");
      await page.locator('label[for="us_solid_contour-smooth"]').click();
      await page.locator('label[for="us_color_score-4"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 5 - High Risk")).toBeVisible();
    });
  });

  test.describe("O-RADS MRI eligibility and protocol", () => {
    test("reconciles retained absent wall enhancement in the result, clipboard and printed report", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Requires the system clipboard and Chromium PDF generation.");
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const copy = page.getByRole("button", { name: "Copy results", exact: true });
      const output = page.getByRole("status", { name: "Calculator results" });
      const alert = page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await choose("modality-mri");
      await choose("study_complete-yes");
      await confirmMRIExam(page);

      for (const retained of [false, true]) {
        if (retained) {
          await chooseValidatedMRILesion(page, "unilocular_simple_no_solid");
          await choose("mri_target-confirmed");
          await choose("mri_nonphysiologic_wall-none");
          await retainExamAnswer(page, ["mri_finding", "mri_target", "mri_solid_tissue"], "mri_nonphysiologic_wall");
        }
        for (const tube of [false, true]) {
          await chooseValidatedMRILesion(page, tube ? "paraovarian" : "multilocular_nonlipid");
          if (tube) {
            await choose("mri_target-confirmed");
            await choose("mri_extraovarian_pattern-tubal_simple_thin");
          } else {
            await choose("mri_solid_tissue-none");
            await choose("mri_multilocular_pattern-nonlipid_smooth_enhancing");
          }
          for (const positive of [false, true]) {
            await choose(positive ? "peritoneal-mri_nodules_or_thickening" : "peritoneal-mri_no_nodules_or_thickening");
            await page.evaluate(() => navigator.clipboard.writeText("unchanged"));
            await calculate.click();
            const grade = positive ? "O-RADS MRI 5 - High Risk" : tube ? "O-RADS MRI 2 - Almost Certainly Benign" : "O-RADS MRI 3 - Low Risk";
            const ppv = positive ? "~90%" : tube ? "<0.5%" : "~5%";
            const printed = await printedReportText(page);
            const warning = tube ? "enhancement is confined to the endosalpingeal folds" : "Both absent wall enhancement and an enhancing wall";
            if (retained) {
              await expect(positive ? output : alert).toContainText(warning);
              expect(printed).toContain(warning.replace(/\s+/g, ""));
              expect(printed).not.toMatch(/<0\.5%|~(?:5|50|90)%/);
            }
            if (retained && !positive) {
              await expect(copy).toHaveCount(0);
              expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("unchanged");
              expect(printed).not.toMatch(/O-RADSMRI[1-5]-/);
              continue;
            }
            await expect(output).toContainText(grade);
            await copy.click();
            const copied = await page.evaluate(() => navigator.clipboard.readText());
            expect(copied).toContain(grade);
            expect(printed).toContain(grade.replace(/\s+/g, ""));
            if (retained) {
              expect(copied).toContain(warning);
              expect(copied).not.toMatch(/<0\.5%|~(?:5|50|90)%/);
            } else {
              await expect(output).toContainText(ppv);
              expect(copied).toContain(ppv);
              expect(printed).toContain(ppv);
            }
          }
        }
      }
    });

    test("reconciles a retained relative slope with an incompatible curve or unavailable reference", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Requires the system clipboard and Chromium PDF generation.");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      await choose("modality-mri");
      await choose("study_complete-yes");
      await confirmMRIExam(page);
      await chooseValidatedMRILesion(page, "nonlipid_solid_enhancing");
      await chooseShoulderedCurve(page, "above");
      await retainExamAnswer(page, ["mri_tic", "mri_myometrial_reference"], "mri_tic_slope");
      await choose("mri_tic-gradual_no_shoulder");
      for (const [reference, warning] of [
        ["available", "Reconcile the enhancement slope"],
        ["dce_unavailable", "Reconcile the myometrial reference"],
      ]) {
        await choose(`mri_myometrial_reference-${reference}`);
        await choose("peritoneal-mri_no_nodules_or_thickening");
        await page.getByRole("button", { name: "Calculate", exact: true }).click();
        await expect(page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert")).toContainText(warning);
        const copy = page.getByRole("button", { name: "Copy results", exact: true });
        await expect(copy).toHaveCount(0);
        const withheld = await printedReportText(page);
        expect(withheld).toContain(warning.replace(/\s+/g, ""));
        expect(withheld).not.toMatch(/O-RADSMRI[1-5]-|~5%/);

        await choose("peritoneal-mri_nodules_or_thickening");
        await page.getByRole("button", { name: "Calculate", exact: true }).click();
        await copy.click();
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        expect(copied).toContain("O-RADS MRI 5 - High Risk");
        expect(copied).toContain(warning);
        expect(copied).not.toContain("~90%");
        const printed = await printedReportText(page);
        expect(printed).toContain("O-RADSMRI5-HighRisk");
        expect(printed).toContain(warning.replace(/\s+/g, ""));
        expect(printed).not.toContain("~90%");
      }
    });

    for (const protocol of ["acr_dce", "acr_non_dce"]) {
      test(`retained ${protocol} lesion assessment without a separate tissue answer in normal and simple-cyst reports`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Verifies the clinical clipboard and printed PDF.");
        const choose = (id) => page.locator(`label[for="${id}"]`).click();
        const calculate = page.getByRole("button", { name: "Calculate", exact: true });
        const copy = page.getByRole("button", { name: "Copy results", exact: true });
        const result = page.getByRole("status", { name: "Calculator results" });
        const warning = "A lesion-specific enhancement assessment was recorded";
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        await choose("modality-mri");
        await choose("study_complete-yes");
        await choose("mri_population-average_nonacute");
        await choose(`mri_protocol-${protocol}`);
        await chooseValidatedMRILesion(page, "nonlipid_solid_enhancing");
        if (protocol === "acr_dce") {
          await chooseShoulderedCurve(page, "above");
        } else {
          await page.locator("#mri_nondce_delay_s").fill("35");
          await choose("mri_nondce_reference-adequate_on_timed_phase");
          await choose("mri_nondce_comparison-above");
        }
        await choose("peritoneal-mri_no_nodules_or_thickening");
        await calculate.click();
        await expect(result).toContainText("O-RADS MRI 5 - High Risk");
        const saved = protocol === "acr_dce"
          ? ["mri_tic", "mri_myometrial_reference", "mri_tic_slope"]
          : ["mri_nondce_comparison", "mri_nondce_reference"];
        for (const answer of saved) await retainExamAnswer(page, ["mri_finding", "mri_target"], answer);

        for (const finding of ["no_lesion", "unilocular_simple_no_solid"]) {
          if (finding === "no_lesion") await choose("mri_finding-no_lesion");
          else {
            await chooseValidatedMRILesion(page, finding);
            await choose("mri_target-confirmed");
            await choose("mri_nonphysiologic_wall-smooth");
          }
          for (const positive of [false, true]) {
            await choose(positive ? "peritoneal-mri_nodules_or_thickening" : "peritoneal-mri_no_nodules_or_thickening");
            await page.evaluate(() => navigator.clipboard.writeText("unchanged"));
            await calculate.click();
            const independent = positive && finding === "unilocular_simple_no_solid";
            if (independent) {
              await expect(result).toContainText("O-RADS MRI 5 - High Risk");
              await expect(result).toContainText(warning);
              await copy.click();
              const copied = await page.evaluate(() => navigator.clipboard.readText());
              expect(copied).toContain("Peritoneal disease");
              expect(copied).toContain(warning);
              expect(copied).not.toContain("~90%");
            } else {
              const alert = page.getByRole("main").getByRole("alert");
              await expect(alert).toContainText(warning);
              if (positive) await expect(alert).toContainText("Peritoneal disease");
              await expect(copy).toHaveCount(0);
              expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("unchanged");
            }
            const printed = await printedReportText(page);
            expect(printed).toContain(warning.replaceAll(" ", ""));
            expect(printed).not.toMatch(/O-RADSMRI[1-4]-|<0\.5%|~(?:5|50|90)%/);
            expect(printed.includes("O-RADSMRI5-HighRisk")).toBe(independent);
          }
        }
      });
    }

    for (const retainedTube of [false, true]) {
      test(`retained ${retainedTube ? "tubal" : "multilocular"} assessment and the opposite MRI pathway in the result, clipboard and PDF`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Verifies the clinical clipboard and printed PDF.");
        const choose = (id) => page.locator(`label[for="${id}"]`).click();
        const calculate = page.getByRole("button", { name: "Calculate", exact: true });
        const copy = page.getByRole("button", { name: "Copy results", exact: true });
        const result = page.getByRole("status", { name: "Calculator results" });
        const warning = "A paraovarian or tubal assessment and a different lesion pathway were recorded";
        const selectLesion = async (tube) => {
          await chooseValidatedMRILesion(page, tube ? "paraovarian" : "multilocular_nonlipid");
          if (tube) {
            await choose("mri_target-confirmed");
            await choose("mri_extraovarian_pattern-tubal_simple_thin");
          } else {
            await choose("mri_solid_tissue-none");
            await choose("mri_multilocular_pattern-nonlipid_smooth_enhancing");
          }
          await choose("peritoneal-mri_no_nodules_or_thickening");
        };
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        await choose("modality-mri");
        await choose("study_complete-yes");
        await confirmMRIExam(page);
        await selectLesion(retainedTube);
        await calculate.click();
        await expect(result).toContainText(retainedTube ? "O-RADS MRI 2" : "O-RADS MRI 3");
        await expect(result).toContainText(retainedTube ? "<0.5%" : "~5%");

        const retained = retainedTube ? "mri_extraovarian_pattern" : "mri_multilocular_pattern";
        await retainExamAnswer(page, ["mri_finding", "mri_target", "mri_solid_tissue"], retained);
        await selectLesion(!retainedTube);
        await page.evaluate(() => navigator.clipboard.writeText("unchanged"));
        await calculate.click();
        await expect(page.getByRole("main").getByRole("alert")).toContainText(warning);
        await expect(copy).toHaveCount(0);
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("unchanged");
        const deferred = await printedReportText(page);
        expect(deferred).toContain(warning.replaceAll(" ", ""));
        expect(deferred).not.toMatch(/O-RADSMRI[1-5]-|<0\.5%|~(?:5|50|90)%/);

        await choose("peritoneal-mri_nodules_or_thickening");
        await calculate.click();
        await expect(result).toContainText("O-RADS MRI 5 - High Risk");
        await copy.click();
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        expect(copied).toContain("Peritoneal disease");
        expect(copied).toContain(warning);
        expect(copied).not.toContain("~90%");
        const printed = await printedReportText(page);
        expect(printed).toContain("O-RADSMRI5-HighRisk");
        expect(printed).toContain(warning.replaceAll(" ", ""));
        expect(printed).not.toContain("~90%");
      });
    }

    test("retained conflicting locularity withholds lower results and numerical PPVs in rendered and exported reports", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "This test verifies the real clipboard and printed PDF.");
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const copy = page.getByRole("button", { name: "Copy results", exact: true });
      const output = page.getByRole("status", { name: "Calculator results" });
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await choose("modality-mri");
      await choose("study_complete-yes");
      await confirmMRIExam(page);
      await choose("mri_finding-multilocular_nonlipid");
      await choose("mri_solid_tissue-none");
      await choose("mri_multilocular_pattern-nonlipid_smooth_enhancing");

      await retainExamAnswer(page, ["mri_finding", "mri_target", "mri_solid_tissue"], "mri_multilocular_pattern");

      await chooseValidatedMRILesion(page, "unilocular_nonsimple_nonlipid");
      await choose("mri_target-confirmed");
      for (const [tissue, curve, slope, peritoneal] of [
        ["dark_t2_dwi", "", "", "mri_no_nodules_or_thickening"],
        ["enhancing_non_dark", "gradual_no_shoulder", "", "mri_no_nodules_or_thickening"],
        ["enhancing_non_dark", "shoulder_plateau", "equal", "mri_no_nodules_or_thickening"],
        ["enhancing_non_dark", "shoulder_plateau", "above", "mri_no_nodules_or_thickening"],
        ["dark_t2_dwi", "", "", "mri_nodules_or_thickening"],
      ]) {
        await choose(`mri_solid_tissue-${tissue}`);
        if (slope) await chooseShoulderedCurve(page, slope);
        else if (curve) await choose(`mri_tic-${curve}`);
        await choose(`peritoneal-${peritoneal}`);
        await page.evaluate(() => navigator.clipboard.writeText("previous clipboard"));
        await calculate.click();
        const independent = peritoneal === "mri_nodules_or_thickening";
        if (independent) {
          await expect(output).toContainText("O-RADS MRI 5 - High Risk");
          await expect(output).toContainText("Reconcile the unilocular and multilocular observations");
          await copy.click();
          const copied = await page.evaluate(() => navigator.clipboard.readText());
          expect(copied).toContain("O-RADS MRI 5 - High Risk");
          expect(copied).toContain("Reconcile the unilocular and multilocular observations");
          expect(copied).not.toContain("~90%");
        } else {
          await expect(page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert")).toContainText("Reconcile the unilocular and multilocular observations");
          await expect(output).not.toContainText(/O-RADS MRI [1-5] -/);
          await expect(copy).toHaveCount(0);
          expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("previous clipboard");
        }
        const printed = await printedReportText(page);
        expect(printed).toContain("Reconciletheunilocularandmultilocularobservations");
        expect(printed).toContain("conflictingobservationsaboutenhancingsolidtissue");
        expect(printed).not.toMatch(/O-RADSMRI[234]-|<0\.5%|~(?:5|50|90)%/);
        expect(printed.includes("O-RADSMRI5-HighRisk")).toBe(independent);
      }
    });

    test("reconciles retained MRI observations before reporting normal adnexa or a no-solid cyst", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      await choose("modality-mri");
      await choose("study_complete-yes");
      await confirmMRIExam(page);
      await chooseValidatedMRILesion(page, "unilocular_nonsimple_nonlipid");
      await choose("mri_target-confirmed");
      await choose("mri_solid_tissue-enhancing_non_dark");
      await chooseShoulderedCurve(page, "above");
      await choose("peritoneal-mri_no_nodules_or_thickening");
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const report = page.getByRole("status", { name: "Calculator results" });
      await calculate.click();
      await expect(report).toContainText("O-RADS MRI 5 - High Risk");

      // A current form clears dependent answers. Exercise older raw payloads
      // against exactly the calculator module this browser already loaded.
      const { conflicts, independent } = await page.evaluate(async () => {
        const file = performance.getEntriesByType("resource").findLast(({ name }) =>
          /\/ORADS(?:\.jsx|-[\w-]+\.js)$/.test(new URL(name).pathname));
        if (!file) throw new Error("Loaded O-RADS calculator module not found");
        const module = await import(file.name);
        const calculator = Object.values(module).find((item) => item?.id === "orads");
        const record = {
          modality: "mri", study_complete: "yes", mri_population: "average_nonacute",
          mri_protocol: "acr_dce", mri_dce_interval_s: "14.99", mri_prior_us: "indeterminate",
          mri_target: "confirmed", mri_solid_tissue: "enhancing_non_dark", mri_nonphysiologic_wall: "smooth",
          mri_tic: "shoulder_plateau", mri_myometrial_reference: "available", mri_tic_slope: "above",
          peritoneal: "mri_no_nodules_or_thickening",
        };
        return {
          conflicts: ["no_lesion", "physiologic", "unilocular_simple_no_solid"].map((mri_finding) =>
            calculator.compute({ ...record, mri_finding })),
          independent: calculator.compute({ ...record, mri_finding: "unilocular_simple_no_solid",
            peritoneal: "mri_nodules_or_thickening" }),
        };
      });
      for (const result of conflicts) {
        expect(result.Error).toMatch(/reconcile/i);
        for (const key of ["O-RADS Category", "PPV", "Category PPV", "Management"]) {
          expect(result).not.toHaveProperty(key);
        }
      }
      expect(independent["O-RADS Category"]).toBe("O-RADS MRI 5 - High Risk");
      expect(independent["Lesion morphology"]).toMatch(/reconcile/i);

      await chooseValidatedMRILesion(page, "unilocular_simple_no_solid");
      await expect(page.locator("#mri_target-confirmed")).not.toBeChecked();
      await choose("mri_target-confirmed");
      await choose("mri_nonphysiologic_wall-smooth");
      await choose("peritoneal-mri_no_nodules_or_thickening");
      await calculate.click();
      await expect(report).toContainText("O-RADS MRI 2 - Almost Certainly Benign");
      await expect(report).toContainText("PPV: <0.5%");
    });

    test("requires an average-risk nonacute presentation even with peritoneal disease or normal adnexa", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const alert = page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert");
      await choose("modality-mri");
      await choose("study_complete-yes");
      await choose("mri_finding-multilocular_nonlipid");
      await choose("peritoneal-mri_nodules_or_thickening");
      for (const [scope, reason] of [["", /confirm average risk/i], ["unknown", /confirm average risk/i],
        ["acute", /acute symptoms/i], ["increased_risk", /increased risk/i]]) {
        if (scope) await choose(`mri_population-${scope}`);
        await calculate.click();
        await expect(alert).toContainText(reason);
        await expect(alert).toContainText(/Peritoneal disease is present/);
        await expect(page.getByRole("button", { name: "Copy results" })).toHaveCount(0);
        await expect(page.getByText(/O-RADS MRI [1-5] - /)).toHaveCount(0);
      }
      await choose("mri_finding-no_lesion");
      await choose("peritoneal-mri_no_nodules_or_thickening");
      await calculate.click();
      await expect(alert).toContainText(/increased risk/i);
      await expect(page.getByText("O-RADS MRI 1 - Normal")).toHaveCount(0);
      await choose("mri_population-average_nonacute");
      await calculate.click();
      await expect(page.getByText("O-RADS MRI 1 - Normal")).toBeVisible();
    });

    test("uses a separate timed non-DCE phase and an adequate reference for tissue-based MRI 4 or 5", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const result = page.getByRole("status", { name: "Calculator results" });
      const alert = page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert");
      await choose("modality-mri");
      await choose("study_complete-yes");
      await confirmMRIExam(page, "20");
      await choose("mri_finding-nonlipid_solid_enhancing");
      await choose("peritoneal-mri_no_nodules_or_thickening");
      await calculate.click();
      await expect(alert).toContainText(/DCE acquisition interval/);
      await choose("mri_protocol-acr_non_dce");
      await expect(page.locator("#mri_dce_interval_s")).toHaveCount(0);
      await expect(page.locator("#mri_nondce_delay_s")).toHaveValue("");
      for (const [delay, comparison, score] of [["29.99", "", 0], ["30", "below", 4],
        ["35", "equal", 4], ["40", "above", 5], ["40.01", "", 0], ["35", "indeterminate", 0]]) {
        await page.locator("#mri_nondce_delay_s").fill(delay);
        if (comparison) {
          await expect(page.locator("#mri_nondce_reference-adequate_on_timed_phase")).not.toBeChecked();
          await expect(page.locator("#mri_nondce_comparison-above")).toHaveCount(0);
          await choose("mri_nondce_reference-adequate_on_timed_phase");
          await choose(`mri_nondce_comparison-${comparison}`);
        }
        await calculate.click();
        if (score) {
          await expect(result).toContainText(`O-RADS MRI ${score} -`);
          await expect(result).toContainText(/PPV is not reported for this non-DCE acquisition/i);
          await expect(result).not.toContainText(/(?:~50|~90)%/);
        } else {
          await expect(alert).toContainText(/non-DCE/);
          await expect(result).not.toContainText(/O-RADS MRI [45] - /);
        }
      }
      await choose("mri_protocol-acr_dce");
      await expect(page.locator("#mri_dce_interval_s")).toHaveValue("");
      await expect(page.locator("#mri_nondce_comparison-above")).toHaveCount(0);
    });

    for (const legacyReference of ["", "unavailable"]) {
      test(`requires a confirmed timed-phase reference even with a ${legacyReference || "blank"} earlier reference`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Verifies clinical clipboard and printed results.");
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        const choose = (id) => page.locator(`label[for="${id}"]`).click();
        const calculate = page.getByRole("button", { name: "Calculate", exact: true });
        const copy = page.getByRole("button", { name: "Copy results", exact: true });
        const alert = page.getByRole("main").getByRole("alert");
        await choose("modality-mri");
        await choose("study_complete-yes");
        await confirmMRIExam(page);
        await chooseValidatedMRILesion(page, "nonlipid_solid_enhancing");
        if (legacyReference) await replayRadioAnswer(page, "mri_myometrial_reference", legacyReference);
        await retainExamAnswer(page, ["mri_protocol"], "mri_myometrial_reference");
        await choose("mri_protocol-acr_non_dce");
        await page.locator("#mri_nondce_delay_s").fill("35");
        await retainExamAnswer(page, ["mri_nondce_reference"], "mri_nondce_comparison");
        for (const [comparison, category] of [["below", 4], ["equal", 4], ["above", 5]]) {
          await choose("mri_nondce_reference-adequate_on_timed_phase");
          await choose(`mri_nondce_comparison-${comparison}`);
          await choose("peritoneal-mri_no_nodules_or_thickening");
          await calculate.click();
          await copy.click();
          const confirmed = await page.evaluate(() => navigator.clipboard.readText());
          expect(confirmed).toContain(`O-RADS MRI ${category} -`);
          expect(confirmed).toContain("35 seconds");
          expect(confirmed).not.toMatch(/~(?:50|90)%/);
          await replayRadioAnswer(page, "mri_nondce_reference", "");
          await calculate.click();
          await expect(alert).toContainText("Confirm an adequate outer myometrium reference on this timed non-DCE phase");
          await expect(copy).toHaveCount(0);
          await expect(page.getByRole("button", { name: "Print Results", exact: true })).toHaveCount(0);
          expect(await printedReportText(page)).not.toMatch(/O-RADSMRI[45]-|~(?:50|90)%/);
          await choose("peritoneal-mri_nodules_or_thickening");
          await calculate.click();
          await copy.click();
          const high = await page.evaluate(() => navigator.clipboard.readText());
          expect(high).toContain("O-RADS MRI 5 - High Risk");
          expect(high).toContain("Reconcile the myometrial reference");
          expect(high).not.toContain("~90%");
          const printed = await printedReportText(page);
          expect(printed).toContain("O-RADSMRI5-HighRisk");
          expect(printed).toContain("Reconcilethemyometrialreference");
          expect(printed).not.toContain("~90%");
        }
      });
    }

    test("a retained uterine reference on dark tissue withholds the lower report and annotates independent peritoneal MRI 5", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Verifies the clinical clipboard and printed PDF.");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const copy = page.getByRole("button", { name: "Copy results", exact: true });
      await choose("modality-mri");
      await choose("study_complete-yes");
      await confirmMRIExam(page);
      await chooseValidatedMRILesion(page, "nonlipid_solid_enhancing");
      await choose("mri_myometrial_reference-uterus_absent");
      await retainExamAnswer(page, ["mri_protocol", "mri_finding", "mri_dce_interval_s"], "mri_myometrial_reference");
      await choose("mri_protocol-acr_non_dce");
      await page.locator("#mri_nondce_delay_s").fill("35");
      await choose("mri_nondce_reference-adequate_on_timed_phase");
      await retainExamAnswer(page, ["mri_protocol", "mri_finding"], "mri_nondce_reference");
      await choose("mri_protocol-acr_dce");
      await page.locator("#mri_dce_interval_s").fill("14.99");
      await chooseValidatedMRILesion(page, "nonlipid_enhancing_dark_t2_dwi");
      await choose("peritoneal-mri_no_nodules_or_thickening");
      await page.evaluate(() => navigator.clipboard.writeText("unchanged"));
      await calculate.click();
      await expect(page.getByRole("main").getByRole("alert")).toContainText("absence of the uterus");
      await expect(copy).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Print Results", exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("unchanged");
      const withheld = await printedReportText(page);
      expect(withheld).toContain("absenceoftheuterus");
      expect(withheld).not.toMatch(/O-RADSMRI[1-5]-|<0.5%|~90%/);

      await choose("peritoneal-mri_nodules_or_thickening");
      await calculate.click();
      await copy.click();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      expect(copied).toContain("O-RADS MRI 5 - High Risk");
      expect(copied).toContain("absence of the uterus");
      expect(copied).not.toMatch(/<0.5%|~90%/);
      const printed = await printedReportText(page);
      expect(printed).toContain("O-RADSMRI5-HighRisk");
      expect(printed).toContain("absenceoftheuterus");
      expect(printed).not.toMatch(/<0.5%|~90%/);
    });

    test("dark tissue with a retained non-dark measurement and disputed reference requires reconciliation", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Verifies the clinical clipboard and printed PDF.");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      await choose("modality-mri");
      await choose("study_complete-yes");
      await confirmMRIExam(page);
      await chooseValidatedMRILesion(page, "nonlipid_solid_enhancing");
      await chooseShoulderedCurve(page, "above");
      await retainExamAnswer(page, ["mri_myometrial_reference", "mri_finding"], "mri_tic_slope");
      await retainExamAnswer(page, ["mri_finding"], "mri_myometrial_reference");
      await choose("mri_myometrial_reference-dce_unavailable");
      await chooseValidatedMRILesion(page, "nonlipid_enhancing_dark_t2_dwi");
      await choose("peritoneal-mri_no_nodules_or_thickening");
      await page.getByRole("button", { name: "Calculate", exact: true }).click();
      const alert = page.getByRole("main").getByRole("alert");
      await expect(alert).toContainText("non-dark enhancing solid tissue");
      await expect(alert).toContainText("Reconcile the myometrial reference");
      const copy = page.getByRole("button", { name: "Copy results", exact: true });
      await expect(copy).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Print Results", exact: true })).toHaveCount(0);

      await choose("peritoneal-mri_nodules_or_thickening");
      await page.getByRole("button", { name: "Calculate", exact: true }).click();
      await copy.click();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      expect(copied).toContain("O-RADS MRI 5 - High Risk");
      expect(copied).toContain("non-dark enhancing solid tissue");
      expect(copied).toContain("Reconcile the myometrial reference");
      expect(copied).not.toMatch(/<0\.5%|~90%/);
      const printed = await printedReportText(page);
      expect(printed).toContain("O-RADSMRI5-HighRisk");
      expect(printed).toContain("non-darkenhancingsolidtissue");
      expect(printed).toContain("Reconcilethemyometrialreference");
      expect(printed).not.toMatch(/<0\.5%|~90%/);
    });

    test("peritoneal MRI 5 preserves protocol-qualified PPV reporting in the clipboard and PDF", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "The check uses Chromium printing and clipboard permissions.");
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await choose("modality-mri");
      await choose("study_complete-yes");
      await confirmMRIExam(page);
      await choose("mri_finding-multilocular_nonlipid");
      await choose("peritoneal-mri_nodules_or_thickening");
      for (const [seconds, cohort, explanation] of [
        ["14.99", "", "prior ultrasound or patient eligibility is unconfirmed"],
        ["14.99", "indeterminate", ""],
        ["15.00", "indeterminate", "At exactly 15 seconds"],
        ["15.01", "indeterminate", "minimum DCE protocol"],
        ["14.99", "first_mri", "first detected on MRI"],
        ["14.99", "characterized", "did not classify this lesion as indeterminate"],
        ["14.99", "outside_cohort", "outside the age"],
        ["14.99", "unknown", "prior ultrasound or patient eligibility is unconfirmed"],
      ]) {
        if (cohort) await choose(`mri_prior_us-${cohort}`);
        await page.locator("#mri_dce_interval_s").fill(seconds);
        await page.getByRole("button", { name: "Calculate", exact: true }).click();
        const visible = page.getByRole("status", { name: "Calculator results" });
        await expect(visible).toContainText("O-RADS MRI 5 - High Risk");
        if (explanation) {
          await expect(visible).toContainText(explanation, { ignoreCase: true });
          await expect(visible).not.toContainText("~90%");
        } else {
          await expect(visible).toContainText("Category PPV: ~90%");
        }
        await page.getByRole("button", { name: "Copy results", exact: true }).click();
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
        const pdf = await getDocument({ data: new Uint8Array(await page.pdf()), useSystemFonts: true }).promise;
        try {
          const pages = [];
          for (let n = 1; n <= pdf.numPages; n++) {
            const printed = await pdf.getPage(n);
            const text = await printed.getTextContent();
            pages.push(text.items.map((item) => item.str).join(""));
          }
          for (const report of [copied, pages.join("")]) {
            const compact = report.replace(/\s+/g, "");
            expect(compact).toContain("O-RADSMRI5-HighRisk");
            if (!explanation) {
              expect(compact).toContain("~90%");
              expect(compact).toContain("borderlineandinvasivetumors");
              expect(compact).toContain("average-riskpatientswithoutacutesymptoms");
              expect(compact).toContain("ACRminimumtechnicalrequirements");
            } else {
              expect(compact).not.toContain("90%");
              expect(compact.toLowerCase()).toContain(explanation.toLowerCase().replace(/\s+/g, ""));
              if (seconds === "15.00") expect(compact).toContain("lessthan15secondsinitstechnicaltable");
            }
          }
        } finally {
          await pdf.destroy();
        }
      }

      await choose("mri_finding-nonlipid_solid_enhancing");
      await expect(page.locator("#mri_prior_us-indeterminate")).not.toBeChecked();
      await expect(page.locator("#mri_prior_us-unknown")).not.toBeChecked();
    });
  });

  test.describe("O-RADS MRI Category 0 - Incomplete", () => {
    test("should return Category 0 for incomplete MRI study", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-no"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS MRI 0 - Incomplete"),
      ).toBeVisible();
      await expect(
        page.locator("text=Additional imaging required"),
      ).toBeVisible();
    });
  });

  test.describe("O-RADS MRI Category 1 - Normal", () => {
    test("reports a positive peritoneal observation before target identification and on an incomplete MRI", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Verifies the system clipboard and the printed report.");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const copy = page.getByRole("button", { name: "Copy results", exact: true });
      const alert = page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert");
      const observation = "peritoneal, mesenteric or omental nodules or irregular thickening";
      await choose("modality-mri");
      await choose("peritoneal-mri_nodules_or_thickening");
      await calculate.click();
      await expect(alert).toContainText(observation);
      await expect(alert).toContainText("select exam completeness");
      await choose("study_complete-yes");
      await confirmMRIExam(page);
      for (const [finding, prompt] of [["", "select the primary MRI finding"], ["lipid", "Confirm macroscopic lipid"], ["retired_morphology", "select the primary MRI finding"]]) {
        if (finding) {
          await replayRadioAnswer(page, "mri_finding", finding);
          await choose("peritoneal-mri_nodules_or_thickening");
        }
        await calculate.click();
        await expect(alert).toContainText(observation);
        await expect(alert).toContainText(prompt);
        await expect(copy).toHaveCount(0);
      }
      const deferred = await printedReportText(page);
      expect(deferred).toContain(observation.replaceAll(" ", ""));
      expect(deferred).not.toMatch(/O-RADSMRI[1-5]-|~(?:5|50|90)%/);

      await choose("study_complete-no");
      await expect(page.locator("#peritoneal-mri_nodules_or_thickening")).toBeChecked();
      await calculate.click();
      await copy.click();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      expect(copied).toContain("O-RADS MRI 0 - Incomplete");
      expect(copied).toContain(observation);
      expect(copied).not.toMatch(/O-RADS MRI [1-5] -|~(?:5|50|90)%/);
      const incomplete = await printedReportText(page);
      expect(incomplete).toContain("O-RADSMRI0-Incomplete");
      expect(incomplete).toContain(observation.replaceAll(" ", ""));
      expect(incomplete).not.toMatch(/~(?:5|50|90)%/);
    });

    test("distinguishes isolated peritoneal disease from a scored lesion and clears it for a new normal exam", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      await choose("modality-mri");
      await choose("study_complete-yes");
      await confirmMRIExam(page);
      await choose("mri_finding-nonlipid_solid_enhancing");
      await choose("peritoneal-mri_nodules_or_thickening");
      await calculate.click();
      await expect(page.getByText("O-RADS MRI 5 - High Risk")).toBeVisible();

      for (const finding of ["physiologic", "no_lesion"]) {
        await choose(`mri_finding-${finding}`);
        await expect(page.locator("#peritoneal-mri_nodules_or_thickening")).not.toBeChecked();
        await calculate.click();
        await expect(page.getByText(/Clarify the peritoneal findings/)).toBeVisible();

        await choose("peritoneal-mri_nodules_or_thickening");
        await calculate.click();
        await expect(page.getByText(/No nonphysiologic adnexal lesion was identified/)).toBeVisible();
        await expect(page.getByText(/O-RADS MRI [15] - /)).toHaveCount(0);
        await expect(page.getByText("Category PPV: ~90%")).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Copy results", exact: true })).toHaveCount(0);

        await choose("peritoneal-uncertain");
        await calculate.click();
        await expect(page.getByText(/Clarify the peritoneal findings/)).toBeVisible();
        await choose("peritoneal-mri_no_nodules_or_thickening");
        await calculate.click();
        await expect(page.getByText("O-RADS MRI 1 - Normal")).toBeVisible();
        await expect(page.getByText("PPV: N/A")).toBeVisible();
      }
    });
  });

  test.describe("O-RADS MRI Category 2 - Almost Certainly Benign", () => {
    test("nonacute tubal MRI with an enhancing mural nodule can meet the peritoneal criterion independently of lower-score morphology", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      await choose("modality-mri");
      await choose("study_complete-yes");
      await confirmMRIExam(page);
      await chooseValidatedMRILesion(page, "paraovarian");
      await choose("mri_target-confirmed");
      await choose("peritoneal-mri_no_nodules_or_thickening");
      await calculate.click();
      await expect(page.getByText(/Confirm an eligible paraovarian or tubal pattern/)).toBeVisible();
      for (const [pattern, category] of [
        ["paraovarian_thin_smooth", "O-RADS MRI 2 - Almost Certainly Benign"],
        ["tubal_simple_thin", "O-RADS MRI 2 - Almost Certainly Benign"],
        ["tubal_nonsimple_thin", "O-RADS MRI 3 - Low Risk"],
      ]) {
        await choose(`mri_extraovarian_pattern-${pattern}`);
        await calculate.click();
        await expect(page.getByText(category)).toBeVisible();
      }
      // The MRI 3 simple-fluid row requires a thick smooth wall/folds and no enhancing solid tissue.
      const thickSmoothTube = page.getByRole("radio", { name: "Dilated tube, simple fluid, thick smooth wall or folds", exact: true });
      await thickSmoothTube.check();
      await calculate.click();
      const report = page.getByRole("status", { name: "Calculator results" });
      await expect(report).toContainText("O-RADS MRI 3 - Low Risk");
      await expect(report).toContainText("PPV: ~5%");
      await expect(report).toContainText(/simple fluid, thick smooth wall or folds.*no enhancing solid tissue/i);
      await expect(report).not.toContainText(/enhancing wall|oncologist referral/i);
      await page.getByRole("radio", { name: /^enhancing solid tissue.*mural nodule/i }).check();
      await expect(thickSmoothTube).not.toBeChecked();
      await calculate.click();
      await expect(page.getByText(/Confirm an eligible paraovarian or tubal pattern/)).toBeVisible();
      await expect(page.getByText(/O-RADS MRI [2-5] - /)).toHaveCount(0);
      await choose("peritoneal-mri_nodules_or_thickening");
      await calculate.click();
      await expect(page.getByText("O-RADS MRI 5 - High Risk")).toBeVisible();
      await expect(page.getByText("Category PPV: ~90%")).toBeVisible();
      await expect(page.getByText(/Peritoneal disease with a nonphysiologic adnexal lesion/)).toBeVisible();

      await choose("mri_target-acute");
      await expect(page.locator("#mri_extraovarian_pattern-other")).toHaveCount(0);
      await expect(page.locator("#peritoneal-mri_nodules_or_thickening")).not.toBeChecked();
      await choose("peritoneal-mri_nodules_or_thickening");
      await calculate.click();
      await expect(page.getByText(/Acute symptoms require clinical assessment/)).toBeVisible();
      await expect(page.getByText(/O-RADS MRI [1-5] - /)).toHaveCount(0);
      await choose("peritoneal-mri_no_nodules_or_thickening");
      await calculate.click();
      await expect(page.getByText(/acute symptoms require clinical assessment/i)).toBeVisible();
      await expect(page.getByText(/O-RADS MRI [1-5] - /)).toHaveCount(0);

      await choose("mri_target-confirmed");
      await expect(page.locator("#mri_extraovarian_pattern-other")).not.toBeChecked();
      await expect(thickSmoothTube).not.toBeChecked();
    });

    test("simple nonphysiologic cysts with absent or smooth wall enhancement both give MRI 2", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      await choose("modality-mri");
      await choose("study_complete-yes");
      await confirmMRIExam(page);
      await chooseValidatedMRILesion(page, "unilocular_simple_no_solid");
      await choose("mri_target-confirmed");
      await choose("peritoneal-mri_no_nodules_or_thickening");
      await choose("mri_nonphysiologic_wall-uncertain");
      await page.getByRole("button", { name: "Calculate" }).click();
      await expect(page.getByRole("alert").filter({ hasText: /wall enhancement/i })).toBeVisible();
      for (const wall of ["none", "smooth"]) {
        await choose(`mri_nonphysiologic_wall-${wall}`);
        await page.getByRole("button", { name: "Calculate" }).click();
        await expect(page.getByText("O-RADS MRI 2 - Almost Certainly Benign")).toBeVisible();
        await expect(page.getByText("PPV: <0.5%")).toBeVisible();
      }
    });

    test("should return Category 2 for dermoid without significant solid tissue", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await confirmMRIExam(page);
      await page.locator('label[for="mri_finding-macroscopic_lipid"]').click();
      await page.locator('label[for="mri_lipid_solid-none_or_minimal_rokitansky"]').click();
      await page.locator('label[for="peritoneal-mri_no_nodules_or_thickening"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS MRI 2 - Almost Certainly Benign"),
      ).toBeVisible();
      await expect(page.getByText("Lipid-containing lesion without enhancing solid tissue or with only minimal Rokitansky nodule enhancement", { exact: true })).toBeVisible();
    });

    test("distinguishes enhancing dark solid tissue from nonenhancing clot in a nonphysiologic hemorrhagic cyst", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      await choose("modality-mri");
      await choose("study_complete-yes");
      await confirmMRIExam(page);
      const darkLabel = page.locator('label[for="mri_finding-nonlipid_enhancing_dark_t2_dwi"]');
      await expect(darkLabel).toContainText(/enhancing solid tissue/i);
      await expect(darkLabel).toContainText(/homogeneously dark.*T2.*high-b-value DWI/i);
      await darkLabel.click();
      await choose("mri_prior_us-indeterminate");
      await choose("peritoneal-mri_no_nodules_or_thickening");
      await calculate.click();
      await expect(page.getByText("O-RADS MRI 2 - Almost Certainly Benign")).toBeVisible();
      await expect(page.getByText("PPV: <0.5%")).toBeVisible();
      await expect(page.getByText("All enhancing solid tissue is homogeneously dark on T2 and high-b-value DWI.", { exact: true })).toBeVisible();

      await chooseValidatedMRILesion(page, "unilocular_nonsimple_nonlipid");
      await expect(page.locator("#mri_finding-nonlipid_enhancing_dark_t2_dwi")).not.toBeChecked();
      await choose("mri_target-confirmed");
      await expect(page.getByRole("button", { name: "Help for Enhancing Solid Tissue", exact: true })).toHaveAttribute("title", /Nonenhancing clot or debris is cyst content/i);
      await choose("mri_solid_tissue-none");
      await choose("mri_nonphysiologic_wall-smooth");
      await choose("mri_nonsimple_fluid-proteinaceous_hemorrhagic_mucinous");
      await choose("peritoneal-mri_no_nodules_or_thickening");
      await calculate.click();
      await expect(page.getByText("O-RADS MRI 3 - Low Risk")).toBeVisible();
      await expect(page.getByText("PPV: ~5%")).toBeVisible();
      await expect(page.getByText("O-RADS MRI 2 - Almost Certainly Benign")).toHaveCount(0);
    });
  });

  test.describe("O-RADS MRI Category 3 - Low Risk", () => {
    test("non-simple unilocular MRI cysts use fluid type only with smooth wall enhancement", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = () => page.getByRole("button", { name: "Calculate" }).click();
      await choose("modality-mri");
      await choose("study_complete-yes");
      await confirmMRIExam(page);
      await chooseValidatedMRILesion(page, "unilocular_nonsimple_nonlipid");
      await choose("mri_target-confirmed");
      await choose("mri_solid_tissue-none");
      await choose("peritoneal-mri_no_nodules_or_thickening");
      await choose("mri_nonphysiologic_wall-smooth");
      await calculate();
      await expect(page.getByText(/Characterize the non-simple fluid/)).toBeVisible();
      await choose("mri_nonsimple_fluid-endometriotic");
      await calculate();
      await expect(page.getByText("O-RADS MRI 2 - Almost Certainly Benign")).toBeVisible();
      await choose("mri_nonsimple_fluid-proteinaceous_hemorrhagic_mucinous");
      await calculate();
      await expect(page.getByText("O-RADS MRI 3 - Low Risk")).toBeVisible();
      await expect(page.getByText("PPV: ~5%")).toBeVisible();
      await choose("mri_nonphysiologic_wall-none");
      await expect(page.locator("#mri_nonsimple_fluid-endometriotic")).toHaveCount(0);
      await calculate();
      await expect(page.getByText("O-RADS MRI 2 - Almost Certainly Benign")).toBeVisible();
      await choose("mri_nonphysiologic_wall-smooth");
      await expect(page.locator("#mri_nonsimple_fluid-proteinaceous_hemorrhagic_mucinous")).not.toBeChecked();
    });

    test("nonfatty multilocular MRI cysts require smooth enhancing wall and septa for MRI 3", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      await choose("modality-mri");
      await choose("study_complete-yes");
      await confirmMRIExam(page);
      await chooseValidatedMRILesion(page, "multilocular_nonlipid");
      await choose("mri_solid_tissue-none");
      await choose("peritoneal-mri_no_nodules_or_thickening");
      await calculate.click();
      await expect(page.getByText(/Confirm a multilocular cyst without lipid/)).toBeVisible();
      await choose("mri_multilocular_pattern-nonlipid_smooth_enhancing");
      await calculate.click();
      await expect(page.getByText("O-RADS MRI 3 - Low Risk")).toBeVisible();
      await expect(page.getByText("PPV: ~5%")).toBeVisible();
      await choose("mri_solid_tissue-dark_t2_dwi");
      await expect(page.locator("#mri_multilocular_pattern-nonlipid_smooth_enhancing")).toHaveCount(0);
      await choose("mri_solid_tissue-none");
      await expect(page.locator("#mri_multilocular_pattern-nonlipid_smooth_enhancing")).not.toBeChecked();
      await choose("mri_multilocular_pattern-other");
      await calculate.click();
      await expect(page.getByText(/Confirm a multilocular cyst without lipid/)).toBeVisible();
      await expect(page.getByText("O-RADS MRI 3 - Low Risk")).toHaveCount(0);
    });

    test("reports gradual enhancement only with a measured lower slope or confirmed uterine absence", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Verifies the system clipboard and the printed report.");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const copy = page.getByRole("button", { name: "Copy results", exact: true });
      const alert = page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert");
      await choose("modality-mri");
      await choose("study_complete-yes");
      await confirmMRIExam(page);
      await chooseValidatedMRILesion(page, "nonlipid_solid_enhancing");
      await choose("peritoneal-mri_no_nodules_or_thickening");
      await choose("mri_tic-gradual_no_shoulder");
      for (const reference of ["", "dce_unavailable", "available"]) {
        if (reference) await choose(`mri_myometrial_reference-${reference}`);
        await calculate.click();
        await expect(alert).toContainText(reference === "available" ? "initial enhancement slope" : "Confirm an adequate outer myometrium reference");
        await expect(copy).toHaveCount(0);
      }
      for (const slope of ["indeterminate", "equal", "above"]) {
        await choose(`mri_tic_slope-${slope}`);
        await calculate.click();
        await expect(alert).toContainText(/enhancement slope/i);
        await expect(copy).toHaveCount(0);
      }
      let pdf = await printedReportText(page);
      expect(pdf).toContain("Reconciletheenhancementslope");
      expect(pdf).not.toMatch(/O-RADSMRI[1-5]-|~5%/);

      await choose("mri_tic_slope-below");
      await calculate.click();
      await copy.click();
      let copied = await page.evaluate(() => navigator.clipboard.readText());
      expect(copied).toContain("O-RADS MRI 3 - Low Risk");
      expect(copied).toContain("slower than the outer myometrium");
      expect(copied).toContain("PPV: ~5%");
      pdf = await printedReportText(page);
      expect(pdf).toContain("slowerthantheoutermyometrium");
      expect(pdf).toContain("~5%");

      await choose("mri_myometrial_reference-uterus_absent");
      await expect(page.locator("#mri_tic_slope-below")).toHaveCount(0);
      await calculate.click();
      await copy.click();
      copied = await page.evaluate(() => navigator.clipboard.readText());
      expect(copied).toContain("O-RADS MRI 3 - Low Risk");
      expect(copied).toContain("does not apply the overall category PPV to this shape-only assessment");
      expect(copied).not.toContain("~5%");
      pdf = await printedReportText(page);
      expect(pdf).toContain("O-RADSMRI3-LowRisk");
      expect(pdf).toContain("doesnotapplytheoverallcategoryPPVtothisshape-onlyassessment");
      expect(pdf).not.toContain("~5%");

      await choose("mri_myometrial_reference-available");
      await expect(page.locator("#mri_tic_slope-below")).not.toBeChecked();
      await calculate.click();
      await expect(alert).toContainText("initial enhancement slope");
      await expect(copy).toHaveCount(0);
    });

    test("requires DCE acquisition at most 15 seconds and scores a gradual curve after hysterectomy", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const interval = page.locator("#mri_dce_interval_s");
      const low = page.locator('label[for="mri_tic-gradual_no_shoulder"]');
      await choose("modality-mri");
      await choose("study_complete-yes");
      await confirmMRIExam(page, "");
      await chooseValidatedMRILesion(page, "nonlipid_solid_enhancing");
      await choose("peritoneal-mri_no_nodules_or_thickening");
      await expect(interval).toHaveValue("");
      await expect(low).toHaveCount(0);
      await calculate.click();
      await expect(page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert")).toContainText(/DCE acquisition interval/i);
      await expect(page.getByText(/O-RADS MRI [345] - /)).toHaveCount(0);

      for (const seconds of ["14.99", "15.00"]) {
        await interval.fill(seconds);
        await expect(low).toContainText(/no shoulder or plateau|without (?:a )?shoulder or plateau/i);
        await expect(low).not.toContainText(/myometri/i);
        await low.click();
        await choose("mri_myometrial_reference-uterus_absent");
        await calculate.click();
        await expect(page.getByText("O-RADS MRI 3 - Low Risk")).toBeVisible();
        await expect(page.getByText("PPV: ~5%")).toHaveCount(0);
        await expect(page.getByRole("status", { name: "Calculator results" })).toContainText("does not apply the overall category PPV to this shape-only assessment");
        if (seconds === "15.00") {
          await expect(page.getByRole("status", { name: "Calculator results" })).toContainText("At exactly 15 seconds");
        }
      }

      await interval.fill("15.01");
      await expect(low).toHaveCount(0);
      await calculate.click();
      await expect(page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert")).toContainText(/DCE acquisition interval/i);
      await expect(page.getByText("O-RADS MRI 3 - Low Risk")).toHaveCount(0);
      await choose("peritoneal-mri_nodules_or_thickening");
      await calculate.click();
      await expect(page.getByText("O-RADS MRI 5 - High Risk")).toBeVisible();
      await expect(page.getByText("Category PPV: ~90%")).toHaveCount(0);
      await expect(page.getByRole("status", { name: "Calculator results" })).toContainText("category PPV is not reported");
      await expect(page.getByText(/Peritoneal disease with a nonphysiologic adnexal lesion/)).toBeVisible();

      await interval.fill("15");
      await expect(page.locator("#mri_tic-gradual_no_shoulder")).not.toBeChecked();
      await expect(page.locator("#mri_myometrial_reference-uterus_absent")).not.toBeChecked();
    });
  });

  test.describe("O-RADS MRI Category 4 - Intermediate Risk", () => {
    test("should return Category 4 for dermoid with large enhancing solid tissue", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await confirmMRIExam(page);
      await chooseValidatedMRILesion(page, "macroscopic_lipid");
      await page.locator('label[for="mri_lipid_solid-present"]').click();
      await page.locator('label[for="peritoneal-mri_no_nodules_or_thickening"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS MRI 4 - Intermediate Risk"),
      ).toBeVisible();
      await expect(page.getByText("PPV: ~50%")).toBeVisible();
      await expect(page.getByText("Lipid-containing lesion with large-volume enhancing solid tissue", { exact: true })).toBeVisible();
    });

    test("a shoulder and plateau require a myometrial reference to distinguish MRI 4 from MRI 5", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      await choose("modality-mri");
      await choose("study_complete-yes");
      await confirmMRIExam(page);
      await choose("mri_finding-nonlipid_solid_enhancing");
      await page.locator("#mri_dce_interval_s").fill("15");
      await choose("mri_tic-shoulder_plateau");
      await choose("mri_myometrial_reference-dce_unavailable");
      await choose("peritoneal-mri_no_nodules_or_thickening");
      await calculate.click();
      await expect(page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert")).toContainText(/outer myometrium/i);
      await expect(page.locator("#mri_tic_slope-above")).toHaveCount(0);
      await expect(page.getByText(/O-RADS MRI [345] - /)).toHaveCount(0);

      await choose("mri_myometrial_reference-available");
      for (const [slope, category] of [
        ["below", "O-RADS MRI 4 - Intermediate Risk"],
        ["equal", "O-RADS MRI 4 - Intermediate Risk"],
        ["above", "O-RADS MRI 5 - High Risk"],
      ]) {
        await choose(`mri_tic_slope-${slope}`);
        await calculate.click();
        await expect(page.getByText(category)).toBeVisible();
      }
      await choose("mri_myometrial_reference-dce_unavailable");
      await calculate.click();
      await expect(page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert")).toContainText(/outer myometrium/i);
      await expect(page.getByText("O-RADS MRI 5 - High Risk")).toHaveCount(0);
      await choose("mri_myometrial_reference-available");
      await expect(page.locator("#mri_tic_slope-above")).not.toBeChecked();
      await choose("mri_tic_slope-indeterminate");
      await calculate.click();
      await expect(page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert")).toContainText(/initial enhancement slope/i);
      await expect(page.getByText(/O-RADS MRI [45] - /)).toHaveCount(0);
    });

    test("should return Category 4 for multilocular with solid tissue and intermediate TIC", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await confirmMRIExam(page);
      await page.locator('label[for="mri_finding-multilocular_nonlipid"]').click();
      await page.locator('label[for="mri_solid_tissue-enhancing_non_dark"]').click();
      await chooseShoulderedCurve(page, "equal");
      await page.locator('label[for="peritoneal-mri_no_nodules_or_thickening"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS MRI 4 - Intermediate Risk"),
      ).toBeVisible();
    });
  });

  test.describe("O-RADS MRI Category 5 - High Risk", () => {
    test("requires a peritoneal answer for lower MRI scores and retains independently established MRI 5", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      await choose("modality-mri");
      await choose("study_complete-yes");
      await confirmMRIExam(page);
      await choose("mri_finding-nonlipid_solid_enhancing");
      await page.locator("#mri_dce_interval_s").fill("15");
      await choose("mri_tic-gradual_no_shoulder");
      await choose("mri_myometrial_reference-available");
      await choose("mri_tic_slope-below");
      await calculate.click();
      await expect(page.getByText(/Unassessed peritoneal findings/)).toBeVisible();
      await expect(page.getByText("O-RADS MRI 3 - Low Risk")).toHaveCount(0);
      await chooseShoulderedCurve(page, "above");
      await calculate.click();
      await expect(page.getByText("O-RADS MRI 5 - High Risk")).toBeVisible();
      await expect(page.getByText(/Unassessed. The lesion independently/)).toBeVisible();
      await choose("mri_tic-gradual_no_shoulder");
      await choose("mri_myometrial_reference-available");
      await choose("mri_tic_slope-below");
      await choose("peritoneal-mri_no_nodules_or_thickening");
      await calculate.click();
      await expect(page.getByText("O-RADS MRI 3 - Low Risk")).toBeVisible();
      await choose("mri_tic-unavailable");
      await calculate.click();
      await expect(page.getByText(/A TIC-based score requires an interpretable/)).toBeVisible();
    });

    test("should return Category 5 for solid tissue with high-risk TIC", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await confirmMRIExam(page);
      await chooseValidatedMRILesion(page, "nonlipid_solid_enhancing");
      await chooseShoulderedCurve(page, "above");
      await page.locator('label[for="peritoneal-mri_no_nodules_or_thickening"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS MRI 5 - High Risk")).toBeVisible();
      await expect(page.getByText("Category PPV: ~90%")).toBeVisible();
      await expect(page.getByText(/oncologist referral/i)).toHaveCount(0);

      await page.locator('label[for="peritoneal-uncertain"]').click();
      await page.getByRole("button", { name: "Calculate", exact: true }).click();
      await expect(page.getByText("O-RADS MRI 5 - High Risk")).toBeVisible();
      await expect(page.getByText("Category PPV: ~90%")).toBeVisible();
      await expect(page.getByText(/Uncertain. The lesion independently/)).toBeVisible();
    });

    for (const finding of ["unilocular_nonsimple_nonlipid", "multilocular_nonlipid"]) {
      test(`scores cystic MRI tissue by signal and clears the old curve when switching (${finding})`, async ({ page }) => {
        const choose = (id) => page.locator(`label[for="${id}"]`).click();
        const calculate = page.getByRole("button", { name: "Calculate", exact: true });
        await choose("modality-mri");
        await choose("study_complete-yes");
        await confirmMRIExam(page);
        await chooseValidatedMRILesion(page, finding);
        if (finding === "unilocular_nonsimple_nonlipid") await choose("mri_target-confirmed");
        await choose("mri_solid_tissue-enhancing_non_dark");
        await chooseShoulderedCurve(page, "above");
        await choose("peritoneal-uncertain");
        await calculate.click();
        await expect(page.getByText("O-RADS MRI 5 - High Risk")).toBeVisible();
        await expect(page.getByText("Category PPV: ~90%")).toBeVisible();

        await choose("mri_solid_tissue-dark_t2_dwi");
        await expect(page.locator("#mri_dce_interval_s")).toHaveValue("14.99");
        await choose("peritoneal-mri_no_nodules_or_thickening");
        await calculate.click();
        await expect(page.getByText("O-RADS MRI 2 - Almost Certainly Benign")).toBeVisible();

        await choose("peritoneal-mri_nodules_or_thickening");
        await calculate.click();
        await expect(page.getByText("O-RADS MRI 5 - High Risk")).toBeVisible();
        await choose("peritoneal-mri_no_nodules_or_thickening");
        await choose("mri_solid_tissue-enhancing_non_dark");
        await expect(page.locator("#mri_dce_interval_s")).toHaveValue("14.99");
        await expect(page.locator("#mri_tic-shoulder_plateau")).not.toBeChecked();
        await calculate.click();
        await expect(page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert")).toContainText(/select the time-intensity curve/i);

        await chooseShoulderedCurve(page, "above");
        await choose(`mri_finding-${finding === "multilocular_nonlipid" ? "unilocular_nonsimple_nonlipid" : "multilocular_nonlipid"}`);
        if (finding === "multilocular_nonlipid") {
          await expect(page.locator("#mri_target-confirmed")).not.toBeChecked();
          await choose("mri_target-confirmed");
        }
        await expect(page.locator("#mri_solid_tissue-enhancing_non_dark")).not.toBeChecked();
        await expect(page.locator("#mri_dce_interval_s")).toHaveValue("14.99");
      });
    }

    test("should return Category 5 for multilocular with solid tissue and high-risk TIC", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await confirmMRIExam(page);
      await chooseValidatedMRILesion(page, "multilocular_nonlipid");
      await page.locator('label[for="mri_solid_tissue-enhancing_non_dark"]').click();
      await chooseShoulderedCurve(page, "above");
      await page.locator('label[for="peritoneal-mri_no_nodules_or_thickening"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS MRI 5 - High Risk")).toBeVisible();
      await expect(page.getByText("Category PPV: ~90%")).toBeVisible();
    });
  });

  test.describe("Peritoneal Disease - Category 5", () => {
    test("a 10 cm US cyst requires a fresh US peritoneal answer; an irregular solid lesion is independently US 5", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const alert = page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert");
      const result = page.getByRole("status", { name: "Calculator results" });
      await choose("modality-us");
      await choose("study_complete-yes");
      await choose("us_menopausal-premenopausal");
      await replayRadioAnswer(page, "us_finding", "simple_cyst");
      await page.locator("#us_size").fill("10");
      await replayRadioAnswer(page, "peritoneal", "present");
      await calculate.click();
      await expect(alert).toContainText(/peritoneal findings/i);
      await expect(result).not.toContainText(/O-RADS US [1-5] -|Referral to gynecologic oncologist/);

      await choose("us_finding-simple_ovarian_cyst");
      await page.locator("#us_size").fill("10");
      for (const oldAnswer of ["present", "mri_nodules_or_thickening", "mri_no_nodules_or_thickening"]) {
        await replayRadioAnswer(page, "peritoneal", oldAnswer);
        await calculate.click();
        await expect(alert).toContainText(/reconfirm the peritoneal findings/i);
        await expect(result).not.toContainText(/O-RADS US [1-5] -|Referral to gynecologic oncologist/);
      }
      await page.getByRole("radio", { name: "Ascites or peritoneal nodules with a confirmed separate cause", exact: true }).check();
      await calculate.click();
      await expect(result).toContainText("O-RADS US 3 - Low Risk");
      await expect(result).toContainText(/confirmed separate cause/);
      await expect(result).toContainText(/within 6 months/);
      await page.getByRole("radio", { name: "Ascites or peritoneal nodules with no other identified cause", exact: true }).check();
      await calculate.click();
      await expect(result).toContainText("O-RADS US 5 - High Risk");
      await expect(result).toContainText("Referral to gynecologic oncologist. Imaging per gynecologic oncology protocol.");

      await choose("us_finding-solid_80_percent");
      await choose("us_solid_contour-irregular");
      for (const oldAnswer of ["present", "mri_nodules_or_thickening"]) {
        await replayRadioAnswer(page, "peritoneal", oldAnswer);
        await calculate.click();
        await expect(result).toContainText("O-RADS US 5 - High Risk");
        await expect(result).toContainText(/Peritoneal findings:.*Unconfirmed.*independently/i);
      }
    });

    for (const [field, currentFinding, warning] of [
      ["mri_nonsimple_fluid", "multilocular_nonlipid", "Reconcile the unilocular and multilocular observations"],
      ["mri_nonphysiologic_wall", "nonlipid_solid_enhancing", "Reconcile the conflicting observations about enhancing solid tissue"],
    ]) {
      test(`retained unilocular cyst assessment on ${currentFinding} reconciles the clinical report and its exports`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Verifies the clinical clipboard and printed PDF.");
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        const choose = (id) => page.locator(`label[for="${id}"]`).click();
        const calculate = page.getByRole("button", { name: "Calculate", exact: true });
        const copy = page.getByRole("button", { name: "Copy results", exact: true });
        await choose("modality-mri");
        await choose("study_complete-yes");
        await confirmMRIExam(page);
        await chooseValidatedMRILesion(page, "unilocular_nonsimple_nonlipid");
        await choose("mri_target-confirmed");
        await choose("mri_solid_tissue-none");
        await choose("mri_nonphysiologic_wall-smooth");
        if (field === "mri_nonsimple_fluid") await choose("mri_nonsimple_fluid-endometriotic");
        await retainExamAnswer(page, ["mri_finding", "mri_solid_tissue"], field);
        await chooseValidatedMRILesion(page, currentFinding);
        if (currentFinding === "multilocular_nonlipid") {
          await choose("mri_solid_tissue-none");
          await choose("mri_multilocular_pattern-nonlipid_smooth_enhancing");
        } else {
          await chooseShoulderedCurve(page, "above");
        }
        await choose("peritoneal-mri_no_nodules_or_thickening");
        await page.evaluate(() => navigator.clipboard.writeText("unchanged"));
        await calculate.click();
        await expect(page.getByRole("main").getByRole("alert")).toContainText(warning);
        await expect(copy).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Print Results", exact: true })).toHaveCount(0);
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("unchanged");
        const deferred = await printedReportText(page);
        expect(deferred).toContain(warning.replaceAll(" ", ""));
        expect(deferred).not.toMatch(/O-RADSMRI[1-5]-|<0.5%|~(?:5|50|90)%/);

        await choose("peritoneal-mri_nodules_or_thickening");
        await calculate.click();
        await copy.click();
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        expect(copied).toContain("O-RADS MRI 5 - High Risk");
        expect(copied).toContain(warning);
        expect(copied).not.toContain("~90%");
        const printed = await printedReportText(page);
        expect(printed).toContain("O-RADSMRI5-HighRisk");
        expect(printed).toContain(warning.replaceAll(" ", ""));
        expect(printed).not.toContain("~90%");
      });
    }

    for (const [source, field, warning] of [
      ["multilocular_nonlipid", "mri_multilocular_pattern", "Reconcile the unilocular and multilocular observations"],
      ["paraovarian", "mri_extraovarian_pattern", "Reconcile the recorded lesion type, origin or lipid content"],
    ]) {
      test(`retained indeterminate ${source} assessment does not confirm a normal or simple unilocular MRI`, async ({ page }) => {
        const choose = (id) => page.locator(`label[for="${id}"]`).click();
        const calculate = page.getByRole("button", { name: "Calculate", exact: true });
        const alert = page.getByRole("main").getByRole("alert");
        await choose("modality-mri");
        await choose("study_complete-yes");
        await confirmMRIExam(page);
        await chooseValidatedMRILesion(page, source);
        if (source === "paraovarian") await choose("mri_target-confirmed");
        else await choose("mri_solid_tissue-none");
        await choose(`${field}-other`);
        await retainExamAnswer(page, ["mri_finding", "mri_target"], field);
        await choose("mri_finding-no_lesion");
        await choose("peritoneal-mri_no_nodules_or_thickening");
        await calculate.click();
        await expect(alert).toContainText("Reconcile the normal or physiologic finding");
        await expect(page.getByRole("button", { name: "Copy results", exact: true })).toHaveCount(0);

        await chooseValidatedMRILesion(page, "unilocular_simple_no_solid");
        await choose("mri_target-confirmed");
        await choose("mri_nonphysiologic_wall-smooth");
        await choose("peritoneal-mri_no_nodules_or_thickening");
        await calculate.click();
        await expect(alert).toContainText(warning);
        await expect(page.getByRole("button", { name: "Copy results", exact: true })).toHaveCount(0);
        await choose("peritoneal-mri_nodules_or_thickening");
        await calculate.click();
        const results = page.getByRole("status", { name: "Calculator results" });
        await expect(results).toContainText("O-RADS MRI 5 - High Risk");
        await expect(results).toContainText(warning);
        await expect(results).not.toContainText("~90%");
      });
    }

    for (const dermoid of ["none", "none_or_minimal_rokitansky", ""]) {
      test(`nonlipid high-risk enhancement and ${dermoid || "cleared"} dermoid answer in the report, clipboard and PDF`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Verifies the clinical clipboard and printed PDF.");
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        const choose = (id) => page.locator(`label[for="${id}"]`).click();
        const calculate = page.getByRole("button", { name: "Calculate", exact: true });
        const copy = page.getByRole("button", { name: "Copy results", exact: true });
        const results = page.getByRole("status", { name: "Calculator results" });
        const caution = "Reconcile the recorded dermoid assessment";
        await choose("modality-mri");
        await choose("study_complete-yes");
        await confirmMRIExam(page);
        await choose("mri_finding-macroscopic_lipid");
        if (dermoid === "none") await replayRadioAnswer(page, "mri_lipid_solid", "none");
        else await choose("mri_lipid_solid-none_or_minimal_rokitansky");
        if (dermoid) await retainExamAnswer(page, ["mri_finding"], "mri_lipid_solid");
        await chooseValidatedMRILesion(page, "nonlipid_solid_enhancing");
        await chooseShoulderedCurve(page, "above");
        for (const positive of [false, true]) {
          await choose(positive ? "peritoneal-mri_nodules_or_thickening" : "peritoneal-mri_no_nodules_or_thickening");
          await page.evaluate(() => navigator.clipboard.writeText("unchanged"));
          await calculate.click();
          if (dermoid && !positive) {
            await expect(page.getByRole("main").getByRole("alert")).toContainText(caution);
            await expect(copy).toHaveCount(0);
            await expect(page.getByRole("button", { name: "Print Results", exact: true })).toHaveCount(0);
            expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("unchanged");
            const printed = await printedReportText(page);
            expect(printed).toContain(caution.replaceAll(" ", ""));
            expect(printed).not.toMatch(/O-RADSMRI[1-5]-|~90%/);
          } else {
            await expect(results).toContainText("O-RADS MRI 5 - High Risk");
            await copy.click();
            const copied = await page.evaluate(() => navigator.clipboard.readText());
            const printed = await printedReportText(page);
            expect(copied).toContain("O-RADS MRI 5 - High Risk");
            expect(printed).toContain("O-RADSMRI5-HighRisk");
            if (dermoid) {
              expect(copied).toContain(caution);
              expect(copied).toContain("Peritoneal disease with a nonphysiologic adnexal lesion");
              expect(copied).not.toContain("~90%");
              expect(printed).toContain(caution.replaceAll(" ", ""));
              expect(printed).not.toContain("~90%");
            } else {
              expect(copied).toContain("Category PPV: ~90%");
              expect(printed).toContain("~90%");
              expect(printed).not.toContain(caution.replaceAll(" ", ""));
            }
          }
        }
      });
    }

    test("MRI distinguishes isolated ascites from qualifying nodules and preserves independent high-risk enhancement", async ({ page }) => {
      const choose = (id) => page.locator(`label[for="${id}"]`).click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const alert = page.getByRole("main", { name: "ACR O-RADS" }).getByRole("alert");
      const result = page.getByRole("status", { name: "Calculator results" });
      await choose("modality-mri");
      await choose("study_complete-yes");
      await confirmMRIExam(page);
      await replayRadioAnswer(page, "mri_finding", "lipid");
      await replayRadioAnswer(page, "peritoneal", "present");
      await calculate.click();
      await expect(alert).toContainText(/peritoneal findings/i);
      await expect(result).not.toContainText(/O-RADS MRI [1-5] -|Category PPV/);

      await chooseValidatedMRILesion(page, "macroscopic_lipid");
      await replayRadioAnswer(page, "mri_lipid_solid", "none");
      await replayRadioAnswer(page, "peritoneal", "present");
      await calculate.click();
      await expect(alert).toContainText(/reconfirm the peritoneal findings/i);
      await expect(result).not.toContainText(/O-RADS MRI [1-5] -|Category PPV/);

      await choose("mri_lipid_solid-none_or_minimal_rokitansky");
      for (const oldAnswer of ["present", "us_unexplained_ascites_or_nodules", "none", "other_cause"]) {
        await replayRadioAnswer(page, "peritoneal", oldAnswer);
        await calculate.click();
        await expect(alert).toContainText(/reconfirm the peritoneal findings/i);
        await expect(result).not.toContainText(/O-RADS MRI [1-5] -|Category PPV/);
      }
      await page.getByRole("radio", { name: /includes isolated ascites/ }).check();
      await calculate.click();
      await expect(result).toContainText("O-RADS MRI 2 - Almost Certainly Benign");
      await page.getByRole("radio", { name: /^Peritoneal, mesenteric, or omental nodules or irregular thickening/ }).check();
      await calculate.click();
      await expect(result).toContainText("O-RADS MRI 5 - High Risk");
      await expect(result).toContainText("Category PPV: ~90%");

      await chooseValidatedMRILesion(page, "nonlipid_solid_enhancing");
      await chooseShoulderedCurve(page, "above");
      for (const oldAnswer of ["present", "us_unexplained_ascites_or_nodules"]) {
        await replayRadioAnswer(page, "peritoneal", oldAnswer);
        await calculate.click();
        await expect(result).toContainText("O-RADS MRI 5 - High Risk");
        await expect(result).toContainText(/Peritoneal findings:.*Unconfirmed.*independently/i);
      }
    });

    test("should return US Category 5 when peritoneal disease present", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-simple_ovarian_cyst"]').click();
      await page.fill('input[id="us_size"]', "12");
      await page.locator('label[for="peritoneal-us_unexplained_ascites_or_nodules"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 5 - High Risk")).toBeVisible();
      await expect(page.getByText(/Malignancy Risk:.*50%/)).toBeVisible();
      await expect(page.locator("text=Peritoneal disease")).toBeVisible();
    });

    test("reassesses peritoneal findings after switching to a normal US ovary or changing modality", async ({ page }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-simple_ovarian_cyst"]').click();
      await page.locator('label[for="peritoneal-us_unexplained_ascites_or_nodules"]').click();
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      await page.getByRole("spinbutton", { name: "Lesion Size (cm)" }).fill("12");
      await calculate.click();
      await expect(page.getByText("O-RADS US 5 - High Risk")).toBeVisible();

      await page.locator('label[for="us_finding-normal_ovary"]').click();
      await expect(page.locator("#peritoneal-us_unexplained_ascites_or_nodules")).toBeVisible();
      await expect(page.locator("#peritoneal-us_unexplained_ascites_or_nodules")).not.toBeChecked();
      await calculate.click();
      await expect(page.getByText(/Select the peritoneal findings/)).toBeVisible();
      for (const [response, observation] of [
        ["us_unexplained_ascites_or_nodules", /Ascites or peritoneal nodules are present/],
        ["uncertain", /The peritoneal findings are uncertain/],
      ]) {
        await page.locator(`label[for="peritoneal-${response}"]`).click();
        await calculate.click();
        await expect(page.getByText(observation)).toContainText("consider other causes");
        await expect(page.getByText("O-RADS US 5 - High Risk")).toHaveCount(0);
        await expect(page.getByText(/No routine imaging follow-up/)).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Copy Results" })).toHaveCount(0);
      }
      await page.locator('label[for="peritoneal-none"]').click();
      await calculate.click();
      await expect(page.getByText("O-RADS US 1 - Normal/Physiologic")).toBeVisible();

      await page.locator('label[for="us_finding-simple_ovarian_cyst"]').click();
      await expect(page.locator("#peritoneal-us_unexplained_ascites_or_nodules")).not.toBeChecked();
      await page.locator('label[for="peritoneal-us_unexplained_ascites_or_nodules"]').click();
      await page.locator('label[for="modality-mri"]').click();
      await expect(page.locator("#study_complete-yes")).not.toBeChecked();
      await page.locator('label[for="study_complete-yes"]').click();
      await confirmMRIExam(page);
      await calculate.click();
      await expect(page.getByText(/select the primary MRI finding/)).toBeVisible();
      await expect(page.getByText("O-RADS MRI 5 - High Risk")).toHaveCount(0);
    });

    for (const finding of ["unilocular_simple_no_solid", "unilocular_nonsimple_nonlipid"]) {
      test(`qualifying peritoneal disease with an established cyst and indeterminate wall on ${finding}`, async ({ page }) => {
        const choose = (id) => page.locator(`label[for="${id}"]`).click();
        const calculate = page.getByRole("button", { name: "Calculate", exact: true });
        await choose("modality-mri");
        await choose("study_complete-yes");
        await confirmMRIExam(page);
        await chooseValidatedMRILesion(page, finding);
        for (const target of ["unanswered", "uncertain"]) {
          if (target === "uncertain") await choose("mri_target-uncertain");
          await choose("peritoneal-mri_nodules_or_thickening");
          await calculate.click();
          await expect(page.getByText(/Confirm a nonphysiologic adnexal lesion before assigning its MRI risk score/)).toBeVisible();
          await expect(page.getByText("O-RADS MRI 5 - High Risk")).toHaveCount(0);
        }

        await choose("mri_target-confirmed");
        await expect(page.locator("#peritoneal-mri_nodules_or_thickening")).not.toBeChecked();
        if (finding === "unilocular_nonsimple_nonlipid") await choose("mri_solid_tissue-none");
        await choose("mri_nonphysiologic_wall-uncertain");
        await choose("peritoneal-mri_no_nodules_or_thickening");
        await calculate.click();
        await expect(page.getByRole("alert").filter({ hasText: /wall enhancement/i })).toBeVisible();
        await expect(page.getByText(/O-RADS MRI [1-5] - /)).toHaveCount(0);

        await choose("peritoneal-mri_nodules_or_thickening");
        await calculate.click();
        await expect(page.getByText("O-RADS MRI 5 - High Risk")).toBeVisible();
        await expect(page.getByText("Category PPV: ~90%")).toBeVisible();
        await expect(page.getByText(/Peritoneal disease with a nonphysiologic adnexal lesion/)).toBeVisible();
        await expect(page.getByText(/oncologist referral/i)).toHaveCount(0);
        await choose("mri_target-uncertain");
        await expect(page.locator("#mri_nonphysiologic_wall-uncertain")).toHaveCount(0);
        await expect(page.locator("#peritoneal-mri_nodules_or_thickening")).not.toBeChecked();
        await choose("mri_target-confirmed");
        if (finding === "unilocular_nonsimple_nonlipid") await choose("mri_solid_tissue-none");
        await expect(page.locator("#mri_nonphysiologic_wall-uncertain")).not.toBeChecked();
      });
    }
  });

  test.describe("Input Validation", () => {
    test("should show error when modality not selected", async ({ page }) => {
      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Please select imaging modality"),
      ).toBeVisible();
    });

    test("should show error for US when primary finding not selected", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      // Don't select primary finding

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Please select the primary US finding"),
      ).toBeVisible();
    });

    test("should show error for MRI when primary finding not selected", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await confirmMRIExam(page);
      // Don't select primary finding

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Please select the primary MRI finding"),
      ).toBeVisible();
    });
  });

  test.describe("References", () => {
    test("should display O-RADS references", async ({ page }) => {
      await expect(
        page.getByRole("heading", { name: "References" }),
      ).toBeVisible();
      await expect(page.getByText("Andreotti RF").first()).toBeVisible();
      await expect(page.getByText("Thomassin-Naggara").first()).toBeVisible();
    });

    test("should have correct number of reference links", async ({ page }) => {
      // Only the first 3 references render by default; expand to show all references
      const expandBtn = page.locator(
        '.references-section button:has-text("more reference")',
      );
      if (await expandBtn.isVisible()) {
        await expandBtn.click();
      }

      const references = page.locator(".references-section");
      await expect(references.getByRole("link")).toHaveCount(9);
      await expect(references.getByRole("link", { name: /Wengert GJ/ }))
        .toHaveAttribute("href", "https://doi.org/10.1148/radiol.210342");
      await expect(references.getByRole("link", { name: /US v2022 lexicon/ }))
        .toHaveAttribute("href", /O-RADS-Ultrasound-v2022-Lexicon\.pdf$/);
      await expect(references.getByRole("link", { name: /MRI assessment categories and non-DCE criteria/ }))
        .toHaveAttribute("href", "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/O-RADS-MRI-Risk-Score-Assessment.pdf");
    });

    test("should have valid PubMed links for primary sources", async ({
      page,
    }) => {
      // O-RADS US 2020 paper (within first 3 references, always visible)
      const usLink = page.locator(
        'a[href="https://pubmed.ncbi.nlm.nih.gov/31687921/"]',
      );
      await expect(usLink).toBeVisible();
      await expect(usLink).toContainText("Radiology. 2020");

      // O-RADS MRI paper (within first 3 references, always visible)
      const mriLink = page.locator(
        'a[href="https://pubmed.ncbi.nlm.nih.gov/35040672/"]',
      );
      await expect(mriLink).toBeVisible();
      await expect(mriLink).toContainText("Radiology. 2022");
    });

    test("should have links to ACR O-RADS official resources", async ({
      page,
    }) => {
      // ACR Ultrasound link is the 4th reference - expand collapsed references first
      const expandBtn = page.locator(
        '.references-section button:has-text("more reference")',
      );
      if (await expandBtn.isVisible()) {
        await expandBtn.click();
      }

      const acrLink = page.locator(
        'a[href="https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/O-RADS/Ultrasound"]',
      );
      await expect(acrLink).toBeVisible();
      await expect(acrLink).toContainText("ACR");
    });
  });
});
