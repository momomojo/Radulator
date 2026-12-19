import { test, expect } from '@playwright/test';
import { navigateToCalculator } from '../../../helpers/calculator-test-helper.js';

function khouryMain(page) {
  return page.getByRole('main', { name: 'Khoury Catheter Selector' });
}

function results(page) {
  return khouryMain(page)
    .getByRole('heading', { name: /^Catalog matches/, level: 3 })
    .locator('xpath=ancestor::div[contains(@class, "space-y-3")][1]');
}

function resultsHeading(page) {
  return results(page).getByRole('heading', { name: /^Catalog matches/, level: 3 });
}

function selectedDetails(page) {
  return khouryMain(page)
    .getByRole('heading', { name: 'Selected Catheter Details', level: 3 })
    .locator('xpath=ancestor::div[contains(@class, "border-blue-200")][1]');
}

function safetySection(page) {
  return khouryMain(page)
    .getByRole('heading', { name: 'Safety Information', level: 3 })
    .locator('xpath=ancestor::div[contains(@class, "border-orange-200")][1]');
}

function searchInput(page) {
  return khouryMain(page).getByLabel('Search by Name or Manufacturer');
}

function selectCatheter(page, name) {
  return results(page).getByRole('button', { name: `Select ${name}` }).click();
}

test.describe('Khoury Catheter Selector', () => {
  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, 'Khoury Catheter Selector');
    await expect(page.getByTestId('calculator-title')).toContainText(
      'Khoury Catheter Selector',
    );
  });

  test('loads the searchable 30-entry catalog without compatibility filters', async ({ page }) => {
    await expect(resultsHeading(page)).toContainText('(30 results)');
    await expect(searchInput(page)).toBeVisible();
    await expect(khouryMain(page).getByLabel('Balloon occlusion required')).toBeVisible();
    await expect(khouryMain(page).getByLabel('Detachable tip required')).toBeVisible();
    await expect(khouryMain(page).getByLabel('Embolic Agent')).toHaveCount(0);
    await expect(khouryMain(page).locator('#coilSize')).toHaveCount(0);
    await expect(khouryMain(page).locator('#microsphereSize')).toHaveCount(0);
    await expect(khouryMain(page)).toContainText(
      'Embolic-agent and quantitative size compatibility are intentionally not inferred here.',
    );
  });

  test('searches by model, manufacturer and category', async ({ page }) => {
    await searchInput(page).fill('Scepter');
    await expect(resultsHeading(page)).toContainText('(3 results)');
    await expect(results(page).getByRole('heading', { name: 'Scepter C', level: 4 })).toBeVisible();
    await expect(results(page).getByRole('heading', { name: 'Scepter XC', level: 4 })).toBeVisible();
    await expect(results(page).getByRole('heading', { name: 'Scepter Mini', level: 4 })).toBeVisible();

    await searchInput(page).fill('Balt');
    await expect(resultsHeading(page)).toContainText('(4 results)');
    await expect(results(page).getByRole('heading', { name: 'Sonic', level: 4 })).toBeVisible();

    await searchInput(page).fill('Flow-Directed');
    await expect(results(page).getByRole('heading', { name: 'Apollo', level: 4 })).toBeVisible();
    await khouryMain(page).getByLabel('Detachable tip required').check();
    await selectCatheter(page, 'Apollo');
    await expect(selectedDetails(page)).toContainText('Flow-Directed');
  });

  test('clears search and handles no results', async ({ page }) => {
    await searchInput(page).fill('does-not-exist');
    await expect(results(page).getByText('No catheters match your criteria.', { exact: true })).toBeVisible();
    await expect(results(page).getByText('Try adjusting your filters.', { exact: true })).toBeVisible();
    await searchInput(page).fill('');
    await expect(resultsHeading(page)).toContainText('(30 results)');
  });

  test('restricts each feature filter to its documented models', async ({ page }) => {
    const names = results(page).getByRole('heading', { level: 4 });
    const balloon = khouryMain(page).getByLabel('Balloon occlusion required');
    await balloon.check();
    await expect(names).toHaveText(['Scepter C', 'Scepter XC', 'Scepter Mini', 'Sniper', 'TransForm']);
    await balloon.uncheck();

    await khouryMain(page).getByLabel('Detachable tip required').check();
    await expect(names).toHaveText(['Sonic', 'Apollo']);
    await balloon.check();
    await expect(names).toHaveCount(0);
  });

  test('clears details even when an edit keeps the same catheter in the results', async ({ page }) => {
    const sonic = results(page).getByRole('button', { name: 'Select Sonic', exact: true });
    await selectCatheter(page, 'Sonic');
    await expect(selectedDetails(page)).toContainText('Sonic');
    await searchInput(page).fill('Sonic');
    await expect(sonic).toHaveAttribute('aria-pressed', 'false');
    await expect(selectedDetails(page)).toHaveCount(0);

    await sonic.click();
    await expect(selectedDetails(page)).toContainText('Sonic');
    await khouryMain(page).getByLabel('Detachable tip required').check();
    await expect(sonic).toHaveAttribute('aria-pressed', 'false');
    await expect(selectedDetails(page)).toHaveCount(0);

    await sonic.click();
    await khouryMain(page).getByRole('button', { name: 'Clear All', exact: true }).click();
    await expect(sonic).toHaveAttribute('aria-pressed', 'false');
    await expect(selectedDetails(page)).toHaveCount(0);
  });

  test('clears stale details on search edits and never resurrects a prior selection', async ({ page }) => {
    await selectCatheter(page, 'Scepter C');
    await expect(selectedDetails(page)).toContainText('Scepter C');

    await searchInput(page).fill('Headway');
    await expect(selectedDetails(page)).toHaveCount(0);
    await expect(results(page).getByRole('button', { name: /selected$/ })).toHaveCount(0);

    await searchInput(page).fill('Scepter');
    await expect(selectedDetails(page)).toHaveCount(0);
    await selectCatheter(page, 'Scepter XC');
    await expect(selectedDetails(page)).toContainText('Scepter XC');
  });

  test('clears stale details when a feature filter changes', async ({ page }) => {
    await selectCatheter(page, 'Sonic');
    await expect(selectedDetails(page)).toContainText('Sonic');

    await khouryMain(page).getByLabel('Balloon occlusion required').check();
    await expect(selectedDetails(page)).toHaveCount(0);
    await expect(results(page).getByRole('heading', { name: 'Sonic', level: 4 })).toHaveCount(0);

    await khouryMain(page).getByLabel('Balloon occlusion required').uncheck();
    await expect(selectedDetails(page)).toHaveCount(0);
    await expect(results(page).getByRole('heading', { name: 'Sonic', level: 4 })).toBeVisible();
  });

  test('surfaces the XT-27 manufacturer warning in search results and details', async ({ page }) => {
    await searchInput(page).fill('XT-27');
    const card = results(page).getByRole('heading', { name: 'Excelsior XT-27', level: 4 }).locator('xpath=ancestor::div[contains(@class, "transition-all")][1]');
    await expect(card).toContainText(
      'Warning: do not use with glue, glue mixture or non-adhesive liquid embolic agent.',
    );

    await selectCatheter(page, 'Excelsior XT-27');
    await expect(selectedDetails(page).getByRole('alert')).toContainText(
      'Manufacturer warning: do not use with glue, glue mixture or non-adhesive liquid embolic agent.',
    );
    await expect(selectedDetails(page).getByRole('link')).toHaveAttribute(
      'href',
      'https://www.stryker.com/content/dam/stryker/neurovascular/products/surpass-evolve-flow-diverter/downloads/US_Excelsior%20XT-27%20DFU.pdf',
    );
  });

  test('surfaces the SL-10 glue warning from the Stryker DFU', async ({ page }) => {
    await searchInput(page).fill('SL-10');
    await expect(results(page)).toContainText('Warning: do not use with glue or glue mixtures.');
    await selectCatheter(page, 'Excelsior SL-10');
    await expect(selectedDetails(page).getByRole('alert')).toContainText(
      'Manufacturer warning: do not use with glue or glue mixtures.',
    );
    await expect(selectedDetails(page).getByRole('link')).toHaveAttribute(
      'href',
      'https://www.stryker.com/content/dam/stryker/neurovascular/products/excelsior-sl-10-microcatheter/resources/Excelsior-SL-10_DFU_US_Mar19.pdf',
    );
  });

  test('corrects Sonic to Balt Extrusion and opens the Balt reference', async ({ page }) => {
    await searchInput(page).fill('Sonic');
    const sonicCard = results(page).getByRole('heading', { name: 'Sonic', level: 4 }).locator('xpath=ancestor::div[contains(@class, "transition-all")][1]');
    await expect(sonicCard).toContainText('Balt Extrusion');
    await selectCatheter(page, 'Sonic');
    await expect(selectedDetails(page)).toContainText('Balt Extrusion');
    await expect(selectedDetails(page).getByRole('link')).toHaveAttribute(
      'href',
      'https://baltgroup.com/products/sonic/',
    );
  });

  test('refers model dimensions to the manufacturer without publishing measurements', async ({ page }) => {
    for (const name of ['Scepter C', 'Scepter XC', 'Scepter Mini', 'Headway Duo']) {
      await selectCatheter(page, name);
      const details = selectedDetails(page);
      await expect(details).toContainText(name);
      await expect(details).toContainText('current manufacturer instructions');
      await expect(details.getByRole('link', { name: 'Open device reference' })).toHaveAttribute('href', /^https:/);
      await expect(details).not.toContainText(/\d\s*(?:cm|mm|inch|mL|psi)|Dead Space|Priming Volume|Compatible Embolic/i);
    }
  });

  test('pairs the selected model with its device reference', async ({ page }) => {
    await searchInput(page).fill('HI-FLO');
    await selectCatheter(page, 'Direxion HI-FLO');
    await expect(selectedDetails(page)).toContainText('Boston Scientific');
    await searchInput(page).fill('Prowler');
    await selectCatheter(page, 'Prowler Select Plus');
    await expect(selectedDetails(page).getByRole('link')).toHaveAttribute(
      'href',
      /K210838[.]pdf#page=4$/,
    );
  });

  test('keeps liquid embolic warnings on cards and in selected details', async ({ page }) => {
    for (const [name, warning] of [
      ['Trevo Trak 21', /contraindicated.*liquid embolic agents.*DMSO.*n-BCA/i],
      ['VIA 27', /liquid embolic materials are contraindicated/],
      ['Scepter Mini', /NBCA.*poppy seed oil/],
      ['Scepter C', /NBCA.*poppy seed oil/],
      ['Scepter XC', /NBCA.*poppy seed oil/],
    ]) {
      await searchInput(page).fill(name);
      await expect(results(page)).toContainText(warning);
      await selectCatheter(page, name);
      await expect(selectedDetails(page).getByRole('alert')).toContainText(warning);
    }
    await expect(selectedDetails(page).getByRole('link')).toHaveAttribute(
      'href',
      /IFU100302X1[.]pdf#page=2$/,
    );
  });

  test('discloses limits on the manufacturer warnings shown', async ({ page }) => {
    await expect(safetySection(page)).toContainText('educational reference only');
    await expect(safetySection(page)).toContainText(
      'Absence of a warning does not establish compatibility',
    );
  });

  test('supports clear-all and keyboard-accessible controls', async ({ page }) => {
    await searchInput(page).fill('Scepter');
    await khouryMain(page).getByLabel('Detachable tip required').check();
    await expect(khouryMain(page).getByText('2 active', { exact: true })).toBeVisible();
    await khouryMain(page).getByRole('button', { name: 'Clear All' }).click();
    await expect(searchInput(page)).toHaveValue('');
    await expect(khouryMain(page).getByLabel('Detachable tip required')).not.toBeChecked();
    await expect(resultsHeading(page)).toContainText('(30 results)');

    await expect(khouryMain(page).getByLabel('Search by Name or Manufacturer')).toBeVisible();
    await expect(khouryMain(page).getByLabel('Balloon occlusion required')).toBeVisible();
    await expect(khouryMain(page).getByLabel('Detachable tip required')).toBeVisible();
  });

  test('remains usable on a narrow mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await expect(page.getByTestId('calculator-title')).toContainText('Khoury Catheter Selector');
    await searchInput(page).fill('XT-27');
    await expect(results(page).getByRole('heading', { name: 'Excelsior XT-27', level: 4 })).toBeVisible();
    await expect(safetySection(page)).toBeVisible();
  });
});
