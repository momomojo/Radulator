import { test, expect } from "@playwright/test";
import { navigateToCalculator, prepareReportClipboard } from "../../../helpers/calculator-test-helper.js";

// Source contract: docs/verification/calculators/radiation-dose-converter.md.
// All expected conversions/CT cases are independent literals.
const report = (page) => page.getByRole("status", { name: "Calculator results" });
const calculate = (page) => page.getByRole("button", { name: "Calculate", exact: true }).click();
const organConfirmation = "select only for organ-equivalent dose from one radiation type, not effective dose";
async function conversion(page, mode, unit, value) {
  await page.locator(`label[for="conversion_mode-${mode}"]`).click();
  await page.locator("#input_value").fill(value);
  await page.locator(`#${mode}_unit`).selectOption(unit);
}
async function ctInputs(page, age = "adult", region = "head", phantom = "16") {
  await page.locator('label[for="include_ct_dose"]').click();
  await page.locator("#ctdi_vol").fill("10");
  await page.locator("#scan_length").fill("10");
  await page.locator("#patient_age").selectOption(age);
  await page.locator("#body_region").selectOption(region);
  await page.locator("#ct_phantom").selectOption(phantom);
}
test.beforeEach(async ({ page }) => {
  await navigateToCalculator(page, "Radiation Dose Converter");
  await expect(page.getByTestId("calculator-title").first()).toHaveText("Radiation Dose Converter");
});
const unitCases = [
  ["absorbed", "Gy", "1", "1 Gy"], ["absorbed", "mGy", "1000", "1 Gy"],
  ["absorbed", "cGy", "100", "1 Gy"], ["absorbed", "rad", "100", "1 Gy"],
  ["equivalent", "Sv", "1", "1 Sv"], ["equivalent", "mSv", "1000", "1 Sv"],
  ["equivalent", "uSv", "1000000", "1 Sv"], ["equivalent", "rem", "100", "1 Sv"],
  ["equivalent", "mrem", "100000", "1 Sv"],
  ["activity", "Bq", "37000000000", "37 GBq"], ["activity", "kBq", "37000000", "37 GBq"],
  ["activity", "MBq", "37000", "37 GBq"], ["activity", "GBq", "37", "37 GBq"],
  ["activity", "Ci", "1", "37 GBq"], ["activity", "mCi", "1000", "37 GBq"],
  ["activity", "uCi", "1000000", "37 GBq"],
];
for (const [mode, unit, value, expected] of unitCases) {
  test(`NIST conversion from ${unit} preserves the physical quantity`, async ({ page }) => {
    await conversion(page, mode, unit, value);
    await calculate(page);
    await expect(report(page).getByText(expected, { exact: true })).toBeVisible();
    await expect(report(page)).not.toContainText(/Infinity|NaN|Below typical|Exceeds annual/);
  });
}
test("invalid, blank and overflow values clear old output and recover, including explicit zero", async ({ page }) => {
  await conversion(page, "absorbed", "Gy", "1");
  await calculate(page);
  for (const value of ["", "-1", "1e308"]) {
    await page.locator("#input_value").fill(value);
    await expect(report(page)).not.toBeVisible();
    await calculate(page);
    await expect(report(page).getByRole("alert")).toBeVisible();
    await expect(report(page)).not.toContainText("1000 mGy");
    await expect(page.getByRole("button", { name: "Copy results", exact: true })).not.toBeVisible();
    await page.locator("#input_value").fill("1");
    await calculate(page);
    await expect(report(page).getByText("1000 mGy", { exact: true })).toBeVisible();
  }
  await page.locator("#input_value").fill("0");
  await calculate(page);
  await expect(report(page).getByText("0 Gy", { exact: true })).toBeVisible();
});
test("decimal drafts remain visible, reject comma input, and recover with scientific notation", async ({ page }) => {
  await conversion(page, "absorbed", "Gy", "");
  const input = page.locator("#input_value");
  await input.pressSequentially("1,7");
  await expect(input).toHaveValue("1,7");
  await expect(page.getByRole("button", { name: "Calculate", exact: true })).toBeDisabled();
  await expect(page.getByRole("status").filter({hasText:"Use a period for decimals."})).toBeVisible();
  await expect(report(page)).not.toBeVisible();

  await input.fill("1.7e-1");
  await calculate(page);
  await expect(report(page).getByText("0.17 Gy", { exact: true })).toBeVisible();
});
async function rejectTransfer(field, kind, value) {
  const prevented = await field.evaluate((el, [kind, value]) => {
    const event = new Event(kind, { bubbles: true, cancelable: true });
    const data = new DataTransfer();
    data.setData("text/plain", value);
    Object.defineProperty(event, kind === "paste" ? "clipboardData" : "dataTransfer", { value: data });
    return !el.dispatchEvent(event);
  }, [kind, value]);
  expect(prevented).toBe(true);
  await expect(field).toHaveValue("↵");
}

test("pasting measurements withdraws the previous dose without joining digits", async ({ page, context, browserName }) => {
  const input = page.locator("#input_value");
  const native = browserName === "chromium";
  if (native) await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const paste = async (value, end) => {
    if (!native) {
      if (value.includes("\n")) return rejectTransfer(input, "paste", value);
      return input.fill(value);
    }
    await page.evaluate((text) => navigator.clipboard.writeText(text), value);
    await input.focus();
    await input.evaluate((el, end) => el.setSelectionRange(0, end ?? el.value.length), end);
    await input.press("ControlOrMeta+v");
  };
  await conversion(page, "absorbed", "Gy", "");
  for (const [value, end] of [["1\n7"], ["10\r\n", 2]]) {
    await paste("1200");
    await calculate(page);
    await expect(report(page).getByText("1200 Gy", { exact: true })).toBeVisible();
    await paste(value, end);
    await expect(input).toHaveValue("↵");
    await expect(report(page)).not.toBeVisible();
    await expect(page.getByRole("button", { name: "Calculate", exact: true })).toBeDisabled();
    await expect(page.getByText(/one measurement at a time/i)).toBeVisible();
  }
  await paste("1.7");
  await calculate(page);
  await expect(report(page).getByText("1.7 Gy", { exact: true })).toBeVisible();
});

test("multiline paste and drop invalidate neutron and CT reports before browser normalization", async ({ page }) => {
  await conversion(page, "equivalent", "Sv", "1");
  await page.locator('label[for="input_is_organ_equivalent"]').click();
  await page.locator("#radiation_type").selectOption("neutron");
  await page.locator("#neutron_energy_mev").fill("1");
  await ctInputs(page);
  for (const [id, kind, value] of [
    ["neutron_energy_mev", "paste", "1\r\n7"],
    ["ctdi_vol", "drop", "1\r7"],
    ["scan_length", "paste", "1\t7"],
    ["input_value", "drop", "1\u20287"],
  ]) {
    await calculate(page);
    await expect(report(page)).toContainText("20.691793");
    const field = page.locator("#" + id);
    await rejectTransfer(field, kind, value);
    await expect(report(page)).not.toBeVisible();
    await expect(page.getByRole("button", { name: "Calculate", exact: true })).toBeDisabled();
    await field.fill("1");
  }
});

test("no calculation selected produces an actionable error rather than reference-table success", async ({ page }) => {
  await calculate(page);
  await expect(report(page).getByRole("alert")).toBeVisible();
  await expect(report(page)).not.toContainText("Common Reference Doses");
});
test("organ inverse requires confirmation and neutron energy; disabling clears derived output", async ({ page }) => {
  await conversion(page, "equivalent", "Sv", "1");
  await expect(page.locator("#radiation_type")).not.toBeVisible();
  await expect(page.locator('label[for="input_is_organ_equivalent"]')).toContainText(organConfirmation);
  await page.locator('label[for="input_is_organ_equivalent"]').click();
  await page.locator("#radiation_type").selectOption("alpha");
  await calculate(page);
  await expect(report(page).getByText("0.05 Gy", { exact: true })).toBeVisible();
  await page.locator("#radiation_type").selectOption("neutron");
  await expect(report(page)).not.toBeVisible();
  await calculate(page);
  await expect(report(page).getByRole("alert")).toBeVisible();
  await page.locator("#neutron_energy_mev").fill("1");
  await calculate(page);
  await expect(report(page)).toContainText("20.691793");
  for (const [energy, weight] of [["50", "5.495898"], ["50.000001", "5.499902"]]) {
    await page.locator("#neutron_energy_mev").fill(energy);
    await calculate(page);
    await expect(report(page).getByText(energy + " MeV", { exact: true })).toBeVisible();
    await expect(report(page)).toContainText(weight);
  }
  await expect(report(page)).toContainText("one radiation type");
  await page.locator('label[for="input_is_organ_equivalent"]').click();
  await expect(page.locator("#neutron_energy_mev")).not.toBeVisible();
  await calculate(page);
  await expect(report(page)).not.toContainText("Corresponding Absorbed Dose");
  await expect(report(page).getByText("1 Sv", { exact: true })).toBeVisible();
});
test("an organ-dose assumption cannot follow a new value, unit or conversion mode", async ({ page }) => {
  await conversion(page, "equivalent", "Sv", "1");
  const confirm = page.locator("#input_is_organ_equivalent");
  const type = page.locator("#radiation_type");
  const value = page.locator("#input_value");
  const unit = page.locator("#equivalent_unit");
  for (const edit of ["value", "unit", "mode"]) {
    await confirm.click();
    await expect(type).toHaveValue("");
    await type.selectOption("alpha");
    await calculate(page);
    await expect(report(page)).toContainText("Corresponding Absorbed Dose");
    if (edit === "value") await value.fill("2");
    if (edit === "unit") await unit.selectOption("mSv");
    if (edit === "mode") {
      await conversion(page, "activity", "MBq", "10");
      await page.locator('label[for="conversion_mode-equivalent"]').click();
      await expect(value).toHaveValue("");
      await expect(unit).toHaveValue("");
      await value.fill("10");
      await unit.selectOption("mSv");
    }
    await expect(confirm).toHaveAttribute("aria-checked", "false");
    await expect(type).toHaveCount(0);
    await expect(report(page)).toHaveCount(0);
    await calculate(page);
    await expect(report(page)).toContainText("Quantity limitation");
    await expect(report(page)).not.toContainText("Corresponding Absorbed Dose");
  }
});

test("switching radiation types or revoking confirmation clears the neutron energy", async ({ page }) => {
  await conversion(page, "equivalent", "Sv", "1");
  const confirm = page.locator("#input_is_organ_equivalent");
  const type = page.locator("#radiation_type");
  const energy = page.locator("#neutron_energy_mev");
  await confirm.click();
  await type.selectOption("neutron");
  await energy.fill("1");
  await type.selectOption("alpha");
  await type.selectOption("neutron");
  await expect(energy).toHaveValue("");
  await energy.fill("2");
  await confirm.click();
  await confirm.click();
  await expect(type).toHaveValue("");
  await type.selectOption("neutron");
  await expect(energy).toHaveValue("");
  await calculate(page);
  await expect(report(page).getByRole("alert")).toBeVisible();
});

for (const [age, region, phantom, expected] of [
  ["0yr", "head", "16", "1.1 mSv"], ["5yr", "abdomen_pelvis", "16", "2.0 mSv"],
  ["10yr", "chest", "16", "1.3 mSv"], ["adult", "chest", "32", "1.4 mSv"],
]) {
  test(`CT reference ${age}/${region}/${phantom} uses source-specific factor`, async ({ page }) => {
    await ctInputs(page, age, region, phantom);
    await calculate(page);
    await expect(report(page).getByText("100.0 mGy·cm", { exact: true })).toBeVisible();
    await expect(report(page).getByText(expected, { exact: true })).toBeVisible();
    await expect(report(page)).toContainText("AAPM Report 96");
    await expect(report(page)).not.toContainText(/Age Adjustment|Typical Range|Equivalent Chest X-rays/);
  });
}
test("changing combined coverage to either isolated region keeps only DLP in the CT report", async ({ page, browserName }) => {
  await prepareReportClipboard(page, browserName);
  await ctInputs(page, "5yr", "abdomen_pelvis", "16");
  await calculate(page);
  await expect(report(page)).toContainText("2.0 mSv");
  for (const region of ["abdomen", "pelvis"]) {
    await page.locator("#body_region").selectOption(region);
    await expect(report(page)).not.toBeVisible();
    await calculate(page);
    await expect(report(page)).toContainText("100.0 mGy·cm");
    await expect(report(page)).toContainText(/estimate withheld/i);
    await page.getByRole("button", { name: "Copy results", exact: true }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain("100.0 mGy·cm");
    expect(copied).toMatch(new RegExp(region + " alone", "i"));
    expect(copied).toMatch(/combined abdomen and pelvis/i);
    expect(copied).not.toMatch(/Estimated Effective Dose|k-factor|CT Formula|2\.0 mSv/i);
  }
  await page.locator("#body_region").selectOption("abdomen_pelvis");
  await calculate(page);
  await expect(report(page)).toContainText("2.0 mSv");
});

test("reports CT effective dose to two significant digits for a 466 mGy·cm exposure", async ({ page }) => {
  await ctInputs(page, "adult", "chest", "32");
  await page.locator("#ctdi_vol").fill("46.6");
  await calculate(page);
  await expect(report(page).getByText("6.5 mSv", { exact: true })).toBeVisible();
  await expect(report(page)).toContainText("466.0 mGy·cm");
});

test("phantom uncertainty withholds E, preserves DLP and recovers without stale estimate", async ({ page }) => {
  await ctInputs(page, "0yr");
  await calculate(page);
  await expect(report(page).getByText("1.1 mSv", { exact: true })).toBeVisible();
  for (const basis of ["32", "unknown"]) {
    await page.locator("#ct_phantom").selectOption(basis);
    await expect(report(page)).not.toBeVisible();
    await calculate(page);
    await expect(report(page)).toContainText("estimate withheld");
    await expect(report(page)).not.toContainText("Estimated Effective Dose");
    await expect(report(page)).toContainText("100.0 mGy·cm");
  }
  await page.locator("#ct_phantom").selectOption("16");
  await calculate(page);
  await expect(report(page).getByText("1.1 mSv", { exact: true })).toBeVisible();
});
test("mixed selected operations fail atomically and recover", async ({ page }) => {
  await conversion(page, "equivalent", "mSv", "5");
  await ctInputs(page);
  await page.locator("#ctdi_vol").fill("");
  await calculate(page);
  await expect(report(page).getByRole("alert")).toBeVisible();
  await expect(report(page)).not.toContainText("0.005 Sv");
  await page.locator("#ctdi_vol").fill("10");
  await calculate(page);
  await expect(report(page).getByText("0.005 Sv", { exact: true })).toBeVisible();
  await expect(report(page).getByText("0.21 mSv", { exact: true })).toBeVisible();
});
test("copy contains calculated values and clinical limitations; print media retains the report", async ({ page, browserName }) => {
  await prepareReportClipboard(page, browserName);
  await ctInputs(page, "0yr");
  await calculate(page);
  await page.getByRole("button", { name: "Copy results", exact: true }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("1.1 mSv");
  expect(copied).toContain("AAPM96");
  expect(copied).toContain("phantom");
  await page.emulateMedia({ media: "print" });
  await expect(report(page)).toBeVisible();
  await expect(report(page).getByText("1.1 mSv", { exact: true })).toBeVisible();
});
test("mobile keyboard calculation, reference links and layout remain usable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await conversion(page, "activity", "MBq", "185");
  await page.getByRole("button", { name: "Calculate", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(report(page)).toContainText("5 mCi");
  await expect(report(page)).toContainText("Activity alone");
  await expect(page.locator('a[href*="nist.gov"]').first()).toBeVisible();
  await expect(page.locator('a[href*="PUB1987_web.pdf"]').first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test.describe("CT report on a fresh mobile viewport", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("retains every report value within the report bounds", async ({ page }, testInfo) => {
    await ctInputs(page, "0yr");
    await calculate(page);
    await expect.poll(() => report(page).evaluate((node) => {
      const bounds = node.getBoundingClientRect();
      return [...node.querySelectorAll("span")].filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.right > bounds.right + 1 || rect.left < bounds.left - 1 || element.scrollWidth > element.clientWidth + 1;
      }).map((element) => element.textContent);
    })).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath("mobile-ct-report.png"), fullPage: true });
  });
});
