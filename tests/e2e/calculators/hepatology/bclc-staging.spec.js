import { test, expect } from '@playwright/test';
import {
  navigateToCalculator,
  verifyThemeConsistency,
  verifyMobileResponsive,
} from '../../../helpers/calculator-test-helper.js';

// Reig et al. BCLC 2022, Figure 1 and stage definitions. Case-specific
// expected answers below are independent of the calculator implementation.
const exam = {
  tumor_number: 'single', largest_tumor_size: '2', all_tumors_size: 'na',
  vascular_invasion: 'none', extrahepatic_spread: 'none', ecog_ps: '0',
  bilirubin: '1', albumin: '4', inr: '1',
  ascites: 'none', encephalopathy: 'none', liver_reserve: 'preserved', transplant_candidate: 'unknown',
};

async function enter(page, answers) {
  for (const [id, value] of Object.entries(answers)) {
    if (value === undefined) continue;
    if (['largest_tumor_size', 'bilirubin', 'albumin', 'inr'].includes(id)) {
      await page.locator('#' + id).fill(value);
    } else {
      await page.locator(`input[name="${id}"][value="${value}"]`).check();
    }
  }
}

const calculate = page => page.getByRole('button', { name: 'Calculate', exact: true }).click();
const results = page => page.getByRole('status', { name: 'Calculator results' });

async function expectHold(page, reason) {
  await calculate(page);
  await expect(results(page)).toContainText(reason);
  await expect(results(page)).not.toContainText(/BCLC Stage|Child-Pugh Score:|Treatment|Prognosis|B-C/);
  await expect(page.getByRole('button', { name: /Copy results|Print Results/i })).toHaveCount(0);
}

test.describe('BCLC Staging Calculator', () => {
  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, 'BCLC Staging (HCC)');
    await expect(page.getByTestId('calculator-title').first()).toContainText('BCLC Staging (HCC)');
    await expect(page.getByTestId('calculator-description')).toContainText('Barcelona Clinic Liver Cancer staging');
  });

  test('identifies the staging framework and shows clinical context at entry', async ({ page }) => {
    const info = page.getByTestId('calculator-info');
    for (const stage of ['0', 'A', 'B', 'C', 'D']) await expect(info).toContainText('Stage ' + stage);
    await expect(info).toContainText('BCLC 2022');
    await expect(page.getByRole('button', { name: /View BCLC 2022 Guidelines/ })).toBeVisible();
    for (const label of [
      'Number of Tumors', 'Largest Tumor Size (cm)', 'All Tumors ≤3 cm?', 'Vascular Invasion',
      'Extrahepatic Spread', 'ECOG Performance Status', 'Clinical Liver Reserve', 'Total Bilirubin (mg/dL)',
      'Serum Albumin (g/dL)', 'INR', 'Ascites', 'Hepatic Encephalopathy', 'Liver Transplant Candidate?',
    ]) await expect(page.locator('label', { hasText: label }).first()).toBeVisible();
    for (const text of [
      'Diameter in cm', 'same blood draw', 'g/dL versus g/L', '1.7–2.2 scores 2 points',
      'HCC-related limitations only', 'jaundice, ascites or encephalopathy', 'Macrovascular tumor invasion only',
    ]) await expect(page.getByText(text, { exact: false }).first()).toBeVisible();
  });

  test('the ECOG 2 to 3 decision uses waking hours and invalidates the earlier stage', async ({ page }) => {
    await expect(page.getByRole('radio', { name: /2 - .*up and about.*half of waking hours/i })).toBeVisible();
    await expect(page.getByRole('radio', { name: /3 - .*bed or chair.*half of waking hours/i })).toBeVisible();
    await enter(page, { ...exam, vascular_invasion: 'portal_main', ecog_ps: '2' });
    await calculate(page);
    await expect(results(page).locator('.text-2xl')).toHaveText('C');
    await enter(page, { ecog_ps: '3' });
    await expect(results(page)).toHaveCount(0);
    await calculate(page);
    await expect(results(page).locator('.text-2xl')).toHaveText('D');
    await enter(page, { ecog_ps: 'uncertain' });
    await expectHold(page, 'attributable to HCC');
  });

  for (const [field, value] of Object.entries({
    bilirubin: '12', albumin: '2', inr: '2', ascites: 'slight', encephalopathy: 'grade1-2',
  })) {
    test('reassess reserve after a change in ' + field, async ({ page }) => {
      await enter(page, exam);
      await calculate(page);
      await expect(results(page).locator('.text-2xl')).toHaveText('0');
      await enter(page, { [field]: value });
      await expect(results(page)).toHaveCount(0);
      await expect(page.locator('input[name="liver_reserve"]:checked')).toHaveCount(0);
      await expectHold(page, 'Clinical Liver Reserve');
      await enter(page, { liver_reserve: 'impaired' });
      await expectHold(page, /transplant/i);
      await enter(page, { transplant_candidate: 'no' });
      await expectHold(page, /severity/);
      await enter(page, { liver_reserve: 'severe' });
      await expect(page.locator('input[name="transplant_candidate"]:checked')).toHaveCount(0);
      await expectHold(page, /transplant/i);
      await enter(page, { transplant_candidate: 'no' });
      await calculate(page);
      await expect(results(page).locator('.text-2xl')).toHaveText('D');
    });
  }

  test('blank exam, missing invasion, recovery and invalidation after clearing size', async ({ page }) => {
    await expectHold(page, 'Number of Tumors');
    await enter(page, { ...exam, vascular_invasion: undefined });
    await expectHold(page, 'Vascular Invasion');
    await enter(page, { vascular_invasion: 'none' });
    await calculate(page);
    await expect(results(page).locator('.text-2xl')).toHaveText('0');
    await enter(page, { largest_tumor_size: '' });
    await expect(results(page)).toHaveCount(0);
    await expectHold(page, 'Largest Tumor Size');
  });

  for (const [name, changes, stage, details] of [
    ['exactly 2 cm', {}, '0', /Very early stage/],
    ['preserves decimal inputs', { largest_tumor_size: '1.95', bilirubin: '0.85', albumin: '4.25', inr: '0.95' }, '0', /5 points \(Class A\)/],
    ['2.01 cm', { largest_tumor_size: '2.01' }, 'A', /Early stage.*2.01 cm/i],
    ['solitary 4.5 cm', { largest_tumor_size: '4.5' }, 'A', /largest diameter 4.5 cm/],
    ['two or three at 3 cm', { tumor_number: '2-3', largest_tumor_size: '3', all_tumors_size: 'yes' }, 'A', /2–3 tumors, all ≤3 cm/],
    ['two or three above 3 cm', { tumor_number: '2-3', largest_tumor_size: '3.01', all_tumors_size: 'no' }, 'B', /Intermediate stage/],
    ['more than three', { tumor_number: '>3', all_tumors_size: 'yes' }, 'B', /More than 3 tumors/],
    ['main portal vein invasion', { vascular_invasion: 'portal_main', ecog_ps: '1' }, 'C', /left\/right\/main trunk/],
    ['distant spread', { extrahepatic_spread: 'distant', ecog_ps: '2' }, 'C', /Distant metastasis/],
    ['invasion and nodal spread', { vascular_invasion: 'portal_segmental', extrahepatic_spread: 'lymph_nodes' }, 'C', /segmental\/sectoral.*Lymph node metastasis/],
    ['major cancer-related symptoms', { ecog_ps: '3' }, 'D', /major cancer-related symptoms/],
    ['confirmed severe dysfunction with no transplant option', {
      liver_reserve: 'severe', transplant_candidate: 'no', bilirubin: '4', albumin: '2',
      inr: '3', ascites: 'moderate', encephalopathy: 'grade3-4',
    }, 'D', /15 points \(Class C\)/],
    ['ECOG 3 despite an unresolved transplant decision', { ecog_ps: '3', liver_reserve: 'impaired' }, 'D', /major cancer-related symptoms/],
    ['ECOG 4 despite a possible transplant', { ecog_ps: '4', liver_reserve: 'severe', transplant_candidate: 'yes' }, 'D', /major cancer-related symptoms/],
    ['preservation is assessed separately from class B', { inr: '2.21' }, '0', /7 points \(Class B\)/],
  ]) {
    test(name, async ({ page }) => {
      await enter(page, { ...exam, ...changes });
      await calculate(page);
      const card = results(page);
      await expect(card.locator('.text-2xl')).toHaveText(stage);
      await expect(card).toContainText(details);
      await expect(card).toContainText('BCLC 2022 initial staging only');
      await expect(card).toContainText('1.7–2.2');
      await expect(card).not.toContainText(/B-C|TACE|Atezolizumab|Treatment|Prognosis|survival/i);
      if (name === 'exactly 2 cm' || name === 'main portal vein invasion') {
        await card.screenshot({ path: `test-results/screenshots/bclc-stage-${stage}.png` });
      }
    });
  }

  for (const [name, changes, reason] of [
    ['contradictory sizes', { tumor_number: '2-3', all_tumors_size: 'yes', largest_tumor_size: '7' }, /largest diameter/],
    ['missing clinical assessment', { liver_reserve: undefined }, /Clinical Liver Reserve/],
    ['uncertain liver reserve', { liver_reserve: 'uncertain' }, /Confirm liver reserve/],
    ['unresolved cause of impairment', { ecog_ps: 'uncertain' }, /attributable to HCC/],
    ['ECOG 1 without spread', { ecog_ps: '1' }, /clinical review/],
    ['class A despite ascites', { ascites: 'slight' }, /Check liver reserve/],
    ['encephalopathy with preserved selected', { encephalopathy: 'grade1-2' }, /Check liver reserve/],
    ['mild impairment with transplant unavailable', { ascites: 'slight', liver_reserve: 'impaired', transplant_candidate: 'no' }, /severity/],
    ['transplant option unresolved', { liver_reserve: 'severe' }, /transplant team review/],
    ['possible transplant', { liver_reserve: 'severe', transplant_candidate: 'yes' }, /transplant team review/],
  ]) {
    test('defers ' + name, async ({ page }) => {
      await enter(page, { ...exam, ...changes });
      await expectHold(page, reason);
    });
  }

  test('links the staging, score, performance and update sources safely', async ({ page }) => {
    await page.getByRole('button', { name: /Show \d+ more reference/i }).click();
    const links = page.locator('.references-section a[href^="http"]');
    await expect(links).toHaveCount(4);
    for (const source of ['PMC8866082', '2227-9059/12/10/2229', 'ecog-acrin.org', '10.1016/j.jhep.2025.10.020']) {
      const link = page.locator(`.references-section a[href*="${source}"]`);
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', /noopener/);
    }
  });

  test('maintains theme consistency', async ({ page }) => {
    await verifyThemeConsistency(page);
  });

  test('remains usable on mobile', async ({ page }) => {
    await verifyMobileResponsive(page);
    await expect(page.getByTestId('calculator-title').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Calculate' })).toBeVisible();
  });
});
