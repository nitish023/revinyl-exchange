/**
 * Part 9's accessibility pass: axe (the engine behind Lighthouse's accessibility score)
 * checks every page against WCAG 2.2 A and AA in a real browser, and the keyboard paths
 * that axe can't judge are walked by hand.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { logIn } from './helpers.js';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Wait until a page has finished loading its parts: no "Loading…" states left. */
async function settled(page) {
  await expect(page.locator('h1').first()).toBeVisible();
  await expect(page.locator('.state-loading')).toHaveCount(0);
}

/** Every WCAG problem axe finds, one line each, so a failure says what to fix. */
async function problems(page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return violations.flatMap((violation) =>
    violation.nodes.map(
      (node) =>
        `${violation.id} (${violation.impact}): ${node.target.join(' ')} - ${violation.help}`,
    ),
  );
}

test('the check itself works: it catches a planted problem', async ({ page }) => {
  await page.goto('/');
  await settled(page);
  await page.evaluate(() => {
    const unlabelled = document.createElement('input');
    unlabelled.id = 'planted';
    document.querySelector('main').append(unlabelled);
  });
  expect((await problems(page)).join('\n')).toMatch(/^label .*#planted/m);
});

const PUBLIC_PAGES = [
  ['the front page', '/'],
  ['search results', '/search?q=astley'],
  ['a pressing', '/release/249504'],
  ['log in', '/login'],
  ['sign up', '/register'],
  ['a page that doesn’t exist', '/no-such-page'],
];

for (const [name, path] of PUBLIC_PAGES) {
  test(`${name} has no WCAG 2.2 AA problems`, async ({ page }) => {
    await page.goto(path);
    await settled(page);
    expect(await problems(page)).toEqual([]);
  });
}

test.describe('logged in', () => {
  test.beforeEach(async ({ page }) => {
    await logIn(page, 'groovegarden');
  });

  for (const [name, path] of [
    ['the Listening Room', '/room'],
    ['bringing in a Discogs collection', '/room/import'],
    ['a pressing, with the ad forms', '/release/249504'],
    ['your notices', '/notices'],
  ]) {
    test(`${name} has no WCAG 2.2 AA problems`, async ({ page }) => {
      await page.goto(path);
      await settled(page);
      expect(await problems(page)).toEqual([]);
    });
  }
});

test.describe('the keyboard', () => {
  test('the first Tab reaches "Skip to the page", which jumps past the masthead', async ({
    page,
  }) => {
    await page.goto('/release/249504');
    await settled(page);
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to the page' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(page.locator('#content')).toBeFocused();
    // The next Tab lands inside the page, not back in the masthead.
    await page.keyboard.press('Tab');
    const inPage = await page.evaluate(() =>
      document.getElementById('content').contains(document.activeElement),
    );
    expect(inPage).toBe(true);
  });

  test('following a link moves focus to the new page and says its title', async ({ page }) => {
    await page.goto('/');
    await settled(page);
    await page
      .getByRole('navigation', { name: 'Sections' })
      .getByRole('link', { name: 'Search the Catalog' })
      .click();
    await expect(page).toHaveURL(/\/search/);
    await expect(page.locator('#content')).toBeFocused();
    await expect(page.locator('[aria-live=polite]', { hasText: 'Search the catalog' })).toHaveCount(
      1,
    );
  });

  test('you can log in with the keyboard alone', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').focus();
    await page.keyboard.type('groovegarden@example.com');
    await page.keyboard.press('Tab');
    await page.keyboard.type('password123');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('link', { name: 'Listening Room' })).toBeVisible();
  });
});
