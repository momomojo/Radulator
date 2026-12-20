import { test, expect } from '@playwright/test';
import { navigateToCalculator, checkReportExports } from '../../../helpers/calculator-test-helper.js';

function calculatorTitle(page) {
  return page.getByTestId('calculator-title');
}

function calculatorDescription(page) {
  return page.getByTestId('calculator-description');
}

function calculatorInfo(page) {
  return page.getByTestId('calculator-info');
}

function dynamicRoiTable(page) {
  return page.getByLabel('Dynamic ROI table');
}

function addRoiButton(page) {
  return dynamicRoiTable(page).getByRole('button', { name: 'Add ROI' });
}

function removeRoiButtons(page) {
  return dynamicRoiTable(page).getByRole('button', { name: 'Remove' });
}

function roiNumber(page, number) {
  return dynamicRoiTable(page).getByText(`#${number}`, { exact: true });
}

function calculateControl(page) {
  return page.getByRole('button', { name: 'Calculate' });
}

function resultsSection(page) {
  return page.getByRole('status', { name: 'Calculator results' });
}

function resultRow(page, label) {
  const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return resultsSection(page)
    .locator('span')
    .filter({ hasText: new RegExp(`^${escapedLabel}:\\s*$`) })
    .locator(
      'xpath=ancestor::div[contains(@class, "justify-between") or contains(@class, "rounded-lg")][1]',
    );
}

async function expectResult(page, label, expected) {
  await expect(resultRow(page, label)).toContainText(expected);
}

/**
 * MR Elastography (Liver) Calculator E2E Tests
 *
 * Tests the MR Elastography calculator for area-weighted mean liver stiffness
 * Formula: Σ(Mi·Ai) / ΣAi
 * where Mi = stiffness in kPa, Ai = ROI area in cm²
 *
 * Standard 60 Hz threshold guidance from Cunha et al. 2024, Figure 3.
 * Other driver frequencies provide arithmetic only.
 */

test.describe('MR Elastography Calculator', () => {

  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, 'MR Elastography (Liver)');
    await expect(calculatorTitle(page)).toContainText('MR Elastography');
  });

  test.describe('Visual Appeal & Theme Matching', () => {

    test('should display calculator with proper styling', async ({ page }) => {
      // Check calculator card is visible
      const card = page.locator('.card, [class*="card"]').filter({ visible: true }).first();
      await expect(card).toBeVisible();

      // Check title is visible and styled
      const title = calculatorTitle(page);
      await expect(title).toBeVisible();

      // Check description is present
      await expect(calculatorDescription(page)).toContainText(
        'Area-weighted mean liver stiffness',
      );
    });

    test('should have responsive design on mobile', async ({ page }) => {
      // Set mobile viewport
      await page.setViewportSize({ width: 375, height: 667 });

      // Calculator should still be visible and usable
      await expect(calculatorTitle(page)).toContainText('MR Elastography');

      // Fields should be accessible on mobile
      const frequencySelect = page.getByLabel('Driver frequency (Hz)');
      await expect(frequencySelect).toBeVisible();
      const area = page.getByLabel('ROI 1 area in cm²');
      await area.fill('123.45');
      expect(await area.evaluate(input => input.clientWidth)).toBeGreaterThan(80);
      await expect(area).toHaveValue('123.45');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    });

    test('should display info section with proper styling', async ({ page }) => {
      // Check if info section exists
      const infoSection = calculatorInfo(page);
      await expect(infoSection).toBeVisible();
      await expect(infoSection).toContainText(
        'Compute the area-weighted mean',
      );

      // Check for reference link
      const refLink = page.getByRole('button', {
        name: /Open LI-RADS QI.*Cunha/i,
      });
      await expect(refLink).toBeVisible();
    });

    test('should display dynamic ROI table with proper styling', async ({ page }) => {
      // Check for dynamic table headers
      const table = dynamicRoiTable(page);
      await expect(
        table.getByRole('heading', { name: 'Dynamic ROIs' }),
      ).toBeVisible();
      await expect(table.getByText('Slice / ROI', { exact: true })).toBeVisible();
      await expect(
        table.getByText('Stiffness (kPa)', { exact: true }),
      ).toBeVisible();
      await expect(table.getByText('ROI Area (cm²)', { exact: true })).toBeVisible();

      // Check for Add ROI button
      const addButton = addRoiButton(page);
      await expect(addButton).toBeVisible();
    });
  });

  test.describe('Frequency Selection', () => {

    test('should have frequency dropdown with standard options', async ({ page }) => {
      const frequencySelect = page.getByLabel('Driver frequency (Hz)');
      await expect(frequencySelect).toBeVisible();

      // Check for common frequencies
      const options = await frequencySelect.locator('option').allTextContents();
      expect(options).toContain('60');
      expect(options).toContain('40');
      expect(options).toContain('50');
      expect(options).toContain('90');
      expect(options).toContain('Other');
    });

    test('should show custom frequency field when "Other" selected', async ({ page }) => {
      const frequencySelect = page.getByLabel('Driver frequency (Hz)');
      await frequencySelect.selectOption('Other');

      // Custom frequency field should become visible
      const customFreq = page.getByLabel('Custom frequency (Hz)');
      await expect(customFreq).toBeVisible();
    });
  });

  test.describe('Input Methods - Individual ROI Fields', () => {

    test('should accept individual ROI values', async ({ page }) => {
      // Enter first ROI
      const roi1Kpa = page.locator('input[id="roi1_kpa"]');
      const roi1Area = page.locator('input[id="roi1_area"]');

      await roi1Kpa.fill('2.8');
      await expect(roi1Kpa).toHaveValue('2.8');

      await roi1Area.fill('50.0');
      await expect(roi1Area).toHaveValue('50.0');
    });

    test('preserves decimal commas and withdraws results when a field contains two measurements', async ({ page }) => {
      const roi1Kpa = page.locator('#roi1_kpa');
      const roi1Area = page.locator('#roi1_area');
      await page.locator('#frequency').selectOption('60');

      // Insert the separator between digits without replacing either one.
      await roi1Kpa.fill('35');
      await roi1Kpa.press('Home');
      await roi1Kpa.press('ArrowRight');
      await page.keyboard.insertText(',');
      await expect(roi1Kpa).toHaveValue('3,5');
      await roi1Area.fill('10');
      await page.locator('#roi_csv').fill('4;20');
      await calculateControl(page).click();
      await expectResult(page, 'Area-weighted Mean (kPa)', '3.83');

      // Editing one field with a second pair must invalidate the previous mean.
      await roi1Kpa.selectText();
      await page.keyboard.insertText('3,5\n4,20');
      await expect(roi1Kpa).toHaveValue('3,5 4,20');
      await expect(calculateControl(page)).toBeDisabled();
      await expect(resultsSection(page)).toHaveCount(0);
    });

    test('should handle multiple individual ROI fields', async ({ page }) => {
      // Enter values in multiple ROI fields
      await page.fill('input[id="roi1_kpa"]', '2.8');
      await page.fill('input[id="roi1_area"]', '50.0');
      await page.fill('input[id="roi2_kpa"]', '3.2');
      await page.fill('input[id="roi2_area"]', '45.0');
      await page.fill('input[id="roi3_kpa"]', '3.6');
      await page.fill('input[id="roi3_area"]', '40.0');

      // All values should be retained
      await expect(page.locator('input[id="roi1_kpa"]')).toHaveValue('2.8');
      await expect(page.locator('input[id="roi2_kpa"]')).toHaveValue('3.2');
      await expect(page.locator('input[id="roi3_kpa"]')).toHaveValue('3.6');
    });
  });

  test.describe('Input Methods - CSV Paste', () => {

    test('should accept CSV input', async ({ page }) => {
      const csvInput = page.getByLabel('Paste ROI CSV');
      const csvData = '2.8, 50\n3.2, 45\n3.6, 40';

      await csvInput.fill(csvData);
      await expect(csvInput).toHaveValue(csvData);
    });

    test('should handle various CSV formats', async ({ page }) => {
      const csvInput = page.getByLabel('Paste ROI CSV');

      // Test semicolon separated
      await csvInput.fill('2.8;50.0\n3.2;45.0');
      await expect(csvInput).toHaveValue('2.8;50.0\n3.2;45.0');

      // Test with spaces
      await csvInput.clear();
      await csvInput.fill('2.8  50.0\n3.2  45.0');
      await expect(csvInput).toHaveValue('2.8  50.0\n3.2  45.0');
    });

    test('should handle European decimal notation', async ({ page }) => {
      const csvInput = page.getByLabel('Paste ROI CSV');

      await page.locator('#frequency').selectOption('60');
      await csvInput.fill('3,0;30,0\n5,0;10,0');
      await calculateControl(page).click();
      await expectResult(page, 'Area-weighted Mean (kPa)', '3.50');
      await expectResult(page, 'Interpretation', '≥F2');
    });

    test('a decimal comma alone cannot supply a missing area or leave a prior report', async ({ page }) => {
      const csv = page.getByLabel('Paste ROI CSV');
      const copy = page.getByRole('button', { name: 'Copy results' });
      const print = page.getByRole('button', { name: 'Print Results' });
      await page.locator('#frequency').selectOption('60');
      for (const paste of ['5,9', '5,9\n4,9']) {
        await csv.fill('5;9\n4;9');
        await calculateControl(page).click();
        await expectResult(page, 'Area-weighted Mean (kPa)', '4.50');
        await expectResult(page, 'Total Area (cm²)', '18.00');
        await expect(copy).toBeVisible();
        await expect(print).toBeVisible();

        await csv.fill(paste);
        await expect(calculateControl(page)).toBeDisabled();
        await expect(calculateControl(page)).toHaveAccessibleDescription(/CSV line 1.*decimal comma.*semicolon/i);
        await expect(resultsSection(page)).toHaveCount(0);
        await expect(copy).toHaveCount(0);
        await expect(print).toHaveCount(0);
      }
    });

    test('withdraws the prior result and copy action for mixed-format paste until corrected', async ({ page }) => {
      const csvInput = page.getByLabel('Paste ROI CSV');

      await page.locator('#frequency').selectOption('60');
      await csvInput.fill('4.9,20\n5.9,9');
      await calculateControl(page).click();
      await expectResult(page, 'Area-weighted Mean (kPa)', '5.21');
      await expect(page.getByRole('button', { name: 'Copy results' })).toBeVisible();

      await csvInput.fill('4,9;20\n5,9');
      await expect(calculateControl(page)).toBeDisabled();
      await expect(calculateControl(page)).toHaveAccessibleDescription(/CSV line 2.*different delimiter|one format/i);
      await expect(resultsSection(page)).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Copy results' })).toHaveCount(0);

      await csvInput.fill('4,9;20\n5,9;9');
      await expect(calculateControl(page)).toBeEnabled();
      await calculateControl(page).click();
      await expectResult(page, 'Area-weighted Mean (kPa)', '5.21');
      await expect(page.getByRole('button', { name: 'Copy results' })).toBeVisible();
    });

    test('requires an explicit leading zero for decimal commas in semicolon CSV', async ({ page }) => {
      const csvInput = page.getByLabel('Paste ROI CSV');

      await expect(calculatorInfo(page)).toContainText(/leading zero.*decimal comma.*0,10/i);
      await csvInput.fill('5;,10');
      await expect(csvInput).toHaveValue('5;,10');
      await expect(calculateControl(page)).toBeDisabled();
      await expect(calculateControl(page)).toHaveAccessibleDescription(/explicit leading zero/i);
      await expect(resultsSection(page)).toHaveCount(0);

      await csvInput.fill('5;0,10');
      await expect(calculateControl(page)).toBeEnabled();
      await calculateControl(page).click();
      await expectResult(page, 'Area-weighted Mean (kPa)', '5.00');
    });
  });

  test.describe('Input Methods - Dynamic ROI Rows', () => {

    test('should have one default dynamic ROI row', async ({ page }) => {
      // Check for first row
      await expect(roiNumber(page, 1)).toBeVisible();

      // Should have stiffness and area inputs for row 1
      const inputs = await page.locator('input[aria-label*="ROI 1"]').count();
      expect(inputs).toBeGreaterThanOrEqual(2);
    });

    test('should add new dynamic ROI rows', async ({ page }) => {
      const addButton = addRoiButton(page);

      // Add a second row
      await addButton.click();
      await expect(roiNumber(page, 2)).toBeVisible();

      // Add a third row
      await addButton.click();
      await expect(roiNumber(page, 3)).toBeVisible();
    });

    test('should accept values in dynamic ROI rows', async ({ page }) => {
      // Fill first dynamic row
      const row1Kpa = page.locator('input[aria-label="ROI 1 stiffness in kPa"]');
      const row1Area = page.locator('input[aria-label="ROI 1 area in cm²"]');

      await row1Kpa.fill('3.5');
      await row1Area.fill('55.0');

      await expect(row1Kpa).toHaveValue('3.5');
      await expect(row1Area).toHaveValue('55.0');
    });

    test('should remove dynamic ROI rows', async ({ page }) => {
      const addButton = addRoiButton(page);

      // Add two more rows (total 3)
      await addButton.click();
      await addButton.click();
      await expect(roiNumber(page, 3)).toBeVisible();

      // Remove the second row
      const removeButtons = removeRoiButtons(page);
      await removeButtons.nth(1).click();

      // Should still have 2 rows
      await expect(roiNumber(page, 2)).toBeVisible();
    });

    test('should not allow removing the last dynamic row', async ({ page }) => {
      const removeButton = removeRoiButtons(page).first();

      // Should be disabled when only one row exists
      await expect(removeButton).toBeDisabled();
    });

    test('should validate dynamic row inputs', async ({ page }) => {
      const row1Kpa = page.locator('input[aria-label="ROI 1 stiffness in kPa"]');

      // Enter invalid value (negative)
      await row1Kpa.fill('-5');

      // Field should show validation state
      await expect(row1Kpa).toHaveAttribute('aria-invalid', 'true');
    });
  });

  test.describe('Calculate Button State', () => {

    test('should disable Calculate button when no valid ROIs', async ({ page }) => {
      const calculateButton = calculateControl(page);

      // Should be disabled initially
      await expect(calculateButton).toBeDisabled();
    });

    test('should enable Calculate when valid ROI entered in fields', async ({ page }) => {
      // Enter valid ROI
      await page.fill('input[id="roi1_kpa"]', '2.8');
      await page.fill('input[id="roi1_area"]', '50.0');

      const calculateButton = calculateControl(page);
      await expect(calculateButton).toBeEnabled();
    });

    test('should enable Calculate when valid CSV entered', async ({ page }) => {
      const csvInput = page.getByLabel('Paste ROI CSV');
      await csvInput.fill('2.8, 50.0');

      const calculateButton = calculateControl(page);
      await expect(calculateButton).toBeEnabled();
    });

    test('should enable Calculate when valid dynamic row entered', async ({ page }) => {
      const row1Kpa = page.locator('input[aria-label="ROI 1 stiffness in kPa"]');
      const row1Area = page.locator('input[aria-label="ROI 1 area in cm²"]');

      await row1Kpa.fill('3.5');
      await row1Area.fill('55.0');

      const calculateButton = calculateControl(page);
      await expect(calculateButton).toBeEnabled();
    });
  });

  test.describe('MRE Calculations - Single ROI', () => {

    for (const [value, expected] of [
      ['2.0', 'Below'], ['2.7', 'Below'], ['3.0', '≥F1'], ['3.3', '≥F1'],
      ['3.5', '≥F2'], ['3.8', '≥F2'], ['4.0', '≥F3'], ['5.0', 'F4'], ['5.2', 'F4'],
    ]) {
      test(`60 Hz threshold at ${value} kPa`, async ({ page }) => {
        await page.locator('#frequency').selectOption('60');
        await page.locator('#roi1_kpa').fill(value);
        await page.locator('#roi1_area').fill('50.0');
        await calculateControl(page).click();
        await expectResult(page, 'Total Area (cm²)', '50.00');
        await expectResult(page, 'Area-weighted Mean (kPa)', Number(value).toFixed(2));
        await expectResult(page, 'Interpretation', expected);
        await expectResult(page, 'Notes', /LI-RADS QI.*SAR 2024/);
      });
    }
  });

  test.describe('MRE Calculations - Multiple ROIs', () => {

    test('Area-weighted mean with 3 ROIs below 3 kPa', async ({ page }) => {
      // Test case:
      // ROI 1: 2.5 kPa, 50 cm²
      // ROI 2: 2.3 kPa, 45 cm²
      // ROI 3: 2.7 kPa, 40 cm²
      // Expected mean: (2.5*50 + 2.3*45 + 2.7*40) / (50+45+40) = 336.5 / 135 = 2.49 kPa

      await page.fill('input[id="roi1_kpa"]', '2.5');
      await page.fill('input[id="roi1_area"]', '50.0');
      await page.fill('input[id="roi2_kpa"]', '2.3');
      await page.fill('input[id="roi2_area"]', '45.0');
      await page.fill('input[id="roi3_kpa"]', '2.7');
      await page.fill('input[id="roi3_area"]', '40.0');

      await calculateControl(page).click();


      await expectResult(page, 'Total Area (cm²)', '135.00');
      await expectResult(page, 'Area-weighted Mean (kPa)', '2.49');
      await expectResult(page, 'ROIs Used', '3 valid ROIs');
    });

    test('Area-weighted mean with 4 ROIs (≥F1 threshold)', async ({ page }) => {
      await page.locator('#frequency').selectOption('60');
      // Test case:
      // ROI 1: 3.2 kPa, 55 cm²
      // ROI 2: 3.4 kPa, 48 cm²
      // ROI 3: 3.1 kPa, 52 cm²
      // ROI 4: 3.5 kPa, 50 cm²
      // Expected mean: (3.2*55 + 3.4*48 + 3.1*52 + 3.5*50) / (55+48+52+50) = 675.4 / 205 = 3.29 kPa

      await page.fill('input[id="roi1_kpa"]', '3.2');
      await page.fill('input[id="roi1_area"]', '55.0');
      await page.fill('input[id="roi2_kpa"]', '3.4');
      await page.fill('input[id="roi2_area"]', '48.0');
      await page.fill('input[id="roi3_kpa"]', '3.1');
      await page.fill('input[id="roi3_area"]', '52.0');
      await page.fill('input[id="roi4_kpa"]', '3.5');
      await page.fill('input[id="roi4_area"]', '50.0');

      await calculateControl(page).click();


      await expectResult(page, 'Total Area (cm²)', '205.00');
      await expectResult(page, 'Area-weighted Mean (kPa)', '3.29');
      await expectResult(page, 'ROIs Used', '4 valid ROIs');
      await expectResult(page, 'Interpretation', '≥F1');
    });

    test('Area-weighted averaging via CSV input', async ({ page }) => {
      const csvInput = page.getByLabel('Paste ROI CSV');
      const csvData = '2.8, 50\n3.2, 45\n3.6, 40';
      // Expected: (2.8*50 + 3.2*45 + 3.6*40) / 135 = 428 / 135 = 3.17 kPa

      await csvInput.fill(csvData);
      await calculateControl(page).click();


      await expectResult(page, 'Total Area (cm²)', '135.00');
      await expectResult(page, 'Area-weighted Mean (kPa)', '3.17');
      await expectResult(page, 'ROIs Used', '3 valid ROIs');
    });

    test('Area-weighted averaging via dynamic rows', async ({ page }) => {
      await page.locator('#frequency').selectOption('60');
      // Add rows and fill values
      const addButton = addRoiButton(page);
      await addButton.click(); // Add 2nd row
      await addButton.click(); // Add 3rd row

      // Fill dynamic rows
      const row1Kpa = page.locator('input[aria-label="ROI 1 stiffness in kPa"]');
      const row1Area = page.locator('input[aria-label="ROI 1 area in cm²"]');
      const row2Kpa = page.locator('input[aria-label="ROI 2 stiffness in kPa"]');
      const row2Area = page.locator('input[aria-label="ROI 2 area in cm²"]');
      const row3Kpa = page.locator('input[aria-label="ROI 3 stiffness in kPa"]');
      const row3Area = page.locator('input[aria-label="ROI 3 area in cm²"]');

      await row1Kpa.fill('4.2');
      await row1Area.fill('50.0');
      await row2Kpa.fill('4.5');
      await row2Area.fill('48.0');
      await row3Kpa.fill('3.9');
      await row3Area.fill('52.0');

      // Expected: (4.2*50 + 4.5*48 + 3.9*52) / 150 = 628.8 / 150 = 4.19 kPa

      await calculateControl(page).click();


      await expectResult(page, 'Total Area (cm²)', '150.00');
      await expectResult(page, 'Area-weighted Mean (kPa)', '4.19');
      await expectResult(page, 'Interpretation', '≥F3');
    });
  });

  test.describe('Driver frequency and incomplete rows', () => {
    for (const hz of ['', '40', '50', '90']) {
      test(`mean only with frequency ${hz || 'omitted'}`, async ({ page }) => {
        if (hz) await page.locator('#frequency').selectOption(hz);
        await page.locator('#roi_csv').fill('4;50');
        await calculateControl(page).click();
        await expectResult(page, 'Frequency', hz ? hz + ' Hz' : 'Not selected');
        await expectResult(page, 'Area-weighted Mean (kPa)', '4.00');
        await expectResult(page, 'Interpretation', /no fibrosis threshold/i);
        await expect(resultsSection(page)).not.toContainText(/F[0-4]|cirrhosis/i);
      });
    }

    test('custom frequency must be complete and cannot persist across choices', async ({ page }) => {
      const frequency = page.locator('#frequency');
      const custom = page.locator('#frequency_other');
      await frequency.selectOption('Other');
      await page.locator('#roi_csv').fill('4;20');
      await expect(calculateControl(page)).toBeDisabled();
      await custom.fill('75');
      await calculateControl(page).click();
      await expectResult(page, 'Frequency', '75 Hz');
      await expectResult(page, 'Interpretation', /no fibrosis threshold/i);
      await frequency.selectOption('60');
      await expect(custom).toHaveCount(0);
      await expect(resultsSection(page)).toHaveCount(0);
      await calculateControl(page).click();
      await expectResult(page, 'Interpretation', '≥F3');
      await frequency.selectOption('Other');
      await expect(custom).toHaveValue('');
      await expect(calculateControl(page)).toBeDisabled();
    });

    test('an incomplete dynamic row invalidates a valid CSV and recovers after correction', async ({ page }) => {
      await page.locator('#frequency').selectOption('60');
      await page.locator('#roi_csv').fill('3;30');
      await calculateControl(page).click();
      await expectResult(page, 'Interpretation', '≥F1');
      const stiffness = page.getByLabel('ROI 1 stiffness in kPa');
      await stiffness.fill('5mg');
      await expect(stiffness).toHaveAttribute('aria-invalid', 'true');
      await stiffness.fill('5');
      await expect(resultsSection(page)).toHaveCount(0);
      await expect(calculateControl(page)).toBeDisabled();
      await expect(calculateControl(page)).toHaveAccessibleDescription(/Dynamic ROI 1/);
      await page.getByLabel('ROI 1 area in cm²').fill('10');
      await calculateControl(page).click();
      await expectResult(page, 'Area-weighted Mean (kPa)', '3.50');
      await expectResult(page, 'Interpretation', '≥F2');
    });
  });

  test.describe('Edge Cases & Error Handling', () => {

    test('should handle zero area gracefully', async ({ page }) => {
      await page.fill('input[id="roi1_kpa"]', '3.0');
      await page.fill('input[id="roi1_area"]', '0');

      const calculateButton = calculateControl(page);
      // Should remain disabled or show error
      await expect(calculateButton).toBeDisabled();
    });

    test('should handle negative stiffness values', async ({ page }) => {
      const row1Kpa = page.locator('input[aria-label="ROI 1 stiffness in kPa"]');
      await row1Kpa.fill('-2.5');

      // Should show validation error
      await expect(row1Kpa).toHaveAttribute('aria-invalid', 'true');
    });

    test('should handle very small ROI areas', async ({ page }) => {
      // Very small but valid area
      await page.fill('input[id="roi1_kpa"]', '3.0');
      await page.fill('input[id="roi1_area"]', '0.1');

      await calculateControl(page).click();


      await expect(resultRow(page, 'Area-weighted Mean (kPa)')).toBeVisible();
    });

    test('should handle very high stiffness values', async ({ page }) => {
      await page.locator('#frequency').selectOption('60');
      await page.fill('input[id="roi1_kpa"]', '10.0');
      await page.fill('input[id="roi1_area"]', '50.0');

      await calculateControl(page).click();


      await expectResult(page, 'Area-weighted Mean (kPa)', '10.00');
      await expectResult(page, 'Interpretation', 'F4');
    });

    test('malformed CSV prevents partial calculation and gives the line number', async ({ page }) => {
      const csvInput = page.getByLabel('Paste ROI CSV');
      // Mix of valid and invalid rows
      const csvData = '2.8, 50\ninvalid, text\n3.2, 45\n, \n3.6, 40';

      for (const pasted of [csvData, '3.0,20\n2,8,50,0', '3.0,20\n4,', '3.0,20\n3,,30']) {
        await csvInput.fill(pasted);
        await expect(calculateControl(page)).toBeDisabled();
        await expect(calculateControl(page)).toHaveAccessibleDescription(/CSV line 2/);
        await expect(resultsSection(page)).toHaveCount(0);
      }
    });

    test('should handle decimal precision correctly', async ({ page }) => {
      await page.fill('input[id="roi1_kpa"]', '3.456789');
      await page.fill('input[id="roi1_area"]', '50.123456');

      await calculateControl(page).click();


      // Should display with 2 decimal precision
      await expectResult(page, 'Area-weighted Mean (kPa)', '3.46');
      await expectResult(page, 'Total Area (cm²)', '50.12');
    });
  });

  test.describe('Combined Input Methods', () => {

    test('should combine fields, CSV, and dynamic rows', async ({ page }) => {
      // Add value to field
      await page.fill('input[id="roi1_kpa"]', '2.8');
      await page.fill('input[id="roi1_area"]', '50.0');

      // Add CSV
      const csvInput = page.getByLabel('Paste ROI CSV');
      await csvInput.fill('3.2, 45');

      // Add dynamic row
      const row1Kpa = page.locator('input[aria-label="ROI 1 stiffness in kPa"]');
      const row1Area = page.locator('input[aria-label="ROI 1 area in cm²"]');
      await row1Kpa.fill('3.6');
      await row1Area.fill('40.0');

      await calculateControl(page).click();


      // Should combine all three inputs (3 ROIs total)
      await expectResult(page, 'ROIs Used', '3 valid ROIs');
      await expectResult(page, 'Total Area (cm²)', '135.00');
    });

    test('should prioritize valid inputs from all sources', async ({ page }) => {
      // Skip a fully blank row when mixing sources
      await page.fill('input[id="roi1_kpa"]', ''); // Empty
      await page.fill('input[id="roi1_area"]', '');

      await page.fill('input[id="roi2_kpa"]', '3.0'); // Valid
      await page.fill('input[id="roi2_area"]', '50.0');

      const csvInput = page.getByLabel('Paste ROI CSV');
      await csvInput.fill('3.5, 45'); // Valid

      await calculateControl(page).click();


      // Should count only 2 valid ROIs
      await expectResult(page, 'ROIs Used', '2 valid ROIs');
    });
  });

  test.describe('Clinical Context & User Guidance', () => {

    test('should display formula in results', async ({ page }) => {
      await page.fill('input[id="roi1_kpa"]', '3.0');
      await page.fill('input[id="roi1_area"]', '50.0');

      await calculateControl(page).click();


      await expectResult(page, 'Formula', /Σ.*Mi.*Ai/i);
    });

    test('should display clinical notes about variability', async ({ page }) => {
      await page.fill('input[id="roi1_kpa"]', '3.5');
      await page.fill('input[id="roi1_area"]', '50.0');

      await calculateControl(page).click();


      await expectResult(
        page,
        'Notes',
        /Cutoffs vary|vendor|frequency|correlate clinically/i,
      );
    });

    test('a value rounding up to a threshold keeps the lower interpretation', async ({ page, browserName }) => {
      await page.locator('#frequency').selectOption('60');
      await page.locator('#roi_csv').fill('3.999,50');
      await calculateControl(page).click();
      await expectResult(page, 'Area-weighted Mean (kPa)', '4.00');
      await expectResult(page, 'Interpretation', '≥F2');
      await expectResult(page, 'Precision', /below the displayed cutoff/);
      await checkReportExports(page, browserName, {
        include: [
          /4\.00/, /≥F2/, /below the displayed cutoff of 4\.00 kPa/,
          /representative sampling/, /obstructive cholestasis/,
        ],
        exclude: [/≥F3/],
      });
    });
  });

  test.describe('References & Citations', () => {

    test('should display all reference citations', async ({ page }) => {
      // Scroll to bottom to see references
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));

      // Check for technical MRE reference
      await expect(
        page.getByRole('link', { name: /Manduca.*2020/i }),
      ).toBeVisible();

      // Check for Mariappan review
      await expect(
        page.getByRole('link', { name: /Mariappan.*2010/i }),
      ).toBeVisible();

      await expect(page.getByRole('link', { name: /Cunha.*2024/i })).toHaveAttribute(
        'href', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10982829/',
      );
    });

    test('should have working reference links', async ({ page }) => {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));

      // Find PMC links
      const pmcLinks = page.locator('a[href*="pmc.ncbi.nlm.nih.gov"]');
      const linkCount = await pmcLinks.count();
      expect(linkCount).toBeGreaterThan(0);

      // Check first link has valid href
      if (linkCount > 0) {
        const firstLink = pmcLinks.first();
        const href = await firstLink.getAttribute('href');
        expect(href).toContain('pmc.ncbi.nlm.nih.gov');

        // Verify link opens in new tab
        const target = await firstLink.getAttribute('target');
        if (target) {
          expect(target).toBe('_blank');
        }
      }
    });
  });

  test.describe('Accessibility', () => {

    test('should have proper labels for all inputs', async ({ page }) => {
      await expect(page.getByLabel('Driver frequency (Hz)')).toBeVisible();
      await expect(page.getByLabel('ROI 1 - Stiffness (kPa)')).toBeVisible();
      await expect(page.getByLabel('ROI 1 - Area (cm²)')).toBeVisible();
    });

    test('should have aria-labels on dynamic row inputs', async ({ page }) => {
      const kpaInput = page.locator('input[aria-label="ROI 1 stiffness in kPa"]');
      const areaInput = page.locator('input[aria-label="ROI 1 area in cm²"]');

      await expect(kpaInput).toBeVisible();
      await expect(areaInput).toBeVisible();
    });

    test('should mark invalid inputs with aria-invalid', async ({ page }) => {
      const row1Kpa = page.locator('input[aria-label="ROI 1 stiffness in kPa"]');
      await row1Kpa.fill('-5');

      await expect(row1Kpa).toHaveAttribute('aria-invalid', 'true');
    });

    test('should be keyboard navigable', async ({ page }) => {
      // Tab through form elements
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');

      // Should be able to focus inputs
      const focusedElement = page.locator(':focus');
      await expect(focusedElement).toBeVisible();
    });

    test('should announce results to screen readers', async ({ page }) => {
      await page.fill('input[id="roi1_kpa"]', '3.0');
      await page.fill('input[id="roi1_area"]', '50.0');
      await calculateControl(page).click();


      // Results section should have aria-live
      const results = resultsSection(page);
      await expect(results).toBeVisible();
    });
  });

  test.describe('Formula Accuracy Verification', () => {

    test('should calculate area-weighted mean correctly - 2 ROIs', async ({ page }) => {
      // Manual calculation:
      // ROI 1: 2.5 kPa × 60 cm² = 150
      // ROI 2: 3.5 kPa × 40 cm² = 140
      // Total: (150 + 140) / (60 + 40) = 290 / 100 = 2.90 kPa

      await page.fill('input[id="roi1_kpa"]', '2.5');
      await page.fill('input[id="roi1_area"]', '60.0');
      await page.fill('input[id="roi2_kpa"]', '3.5');
      await page.fill('input[id="roi2_area"]', '40.0');

      await calculateControl(page).click();


      await expectResult(page, 'Total Area (cm²)', '100.00');
      await expectResult(page, 'Area-weighted Mean (kPa)', '2.90');
    });

    test('should calculate area-weighted mean correctly - 5 ROIs', async ({ page }) => {
      // Use CSV for easier 5 ROI input
      // Manual calculation:
      // 2.0*30 + 2.5*35 + 3.0*40 + 3.5*25 + 4.0*20 = 60+87.5+120+87.5+80 = 435
      // Total area: 30+35+40+25+20 = 150
      // Mean: 435 / 150 = 2.90 kPa

      const csvInput = page.getByLabel('Paste ROI CSV');
      await csvInput.fill('2.0, 30\n2.5, 35\n3.0, 40\n3.5, 25\n4.0, 20');

      await calculateControl(page).click();


      await expectResult(page, 'Total Area (cm²)', '150.00');
      await expectResult(page, 'Area-weighted Mean (kPa)', '2.90');
      await expectResult(page, 'ROIs Used', '5 valid ROIs');
    });

    test('should verify area-weighting vs simple average', async ({ page }) => {
      // Demonstrate that area-weighting matters:
      // ROI 1: 2.0 kPa × 90 cm² = 180
      // ROI 2: 5.0 kPa × 10 cm² = 50
      // Area-weighted mean: 230 / 100 = 2.30 kPa
      // Simple average would be: (2.0 + 5.0) / 2 = 3.5 kPa
      // This shows the calculator properly weights by area

      await page.fill('input[id="roi1_kpa"]', '2.0');
      await page.fill('input[id="roi1_area"]', '90.0');
      await page.fill('input[id="roi2_kpa"]', '5.0');
      await page.fill('input[id="roi2_area"]', '10.0');

      await calculateControl(page).click();


      // Should be 2.30, not 3.50
      await expectResult(page, 'Area-weighted Mean (kPa)', '2.30');
      // Should NOT show 3.5
      await expect(resultRow(page, 'Area-weighted Mean (kPa)')).not.toContainText(
        /3\.5/,
      );
    });
  });

  test.describe('Multi-Row Table UI', () => {

    test('should display table with proper column headers', async ({ page }) => {
      // Check all three column headers
      const table = dynamicRoiTable(page);
      await expect(table.getByText('Slice / ROI', { exact: true })).toBeVisible();
      await expect(
        table.getByText('Stiffness (kPa)', { exact: true }),
      ).toBeVisible();
      await expect(table.getByText('ROI Area (cm²)', { exact: true })).toBeVisible();
    });

    test('should maintain table layout with multiple rows', async ({ page }) => {
      const addButton = addRoiButton(page);

      // Add multiple rows
      for (let i = 0; i < 5; i++) {
        await addButton.click();
      }

      // Check all row numbers are visible
      for (let i = 1; i <= 6; i++) {
        await expect(roiNumber(page, i)).toBeVisible();
      }
    });

    test('should show helpful tip text above table', async ({ page }) => {
      await expect(dynamicRoiTable(page)).toContainText(
        /paste multiple pairs.*CSV.*add rows here/i,
      );
    });

    test('should have placeholder text in dynamic row inputs', async ({ page }) => {
      const kpaInput = page.locator('input[aria-label="ROI 1 stiffness in kPa"]');
      const placeholder = await kpaInput.getAttribute('placeholder');
      expect(placeholder).toBeTruthy();
    });
  });
});
