/**
 * Part 20 in a real browser: a buyer sets a price alert on a pressing; another trader lists
 * a matching copy from a second browser; the buyer's Notices count goes up live, with no
 * reload, and the Notices page shows what was found.
 */
import { expect, test } from '@playwright/test';
import { logIn } from './helpers.js';

const RELEASE = 249504;

/** Send an API request from a logged-in page, as that page's own code would. */
async function api(page, method, path, body) {
  return page.evaluate(
    async ([verb, url, payload]) => {
      const response = await fetch(url, {
        method: verb,
        headers: { 'Content-Type': 'application/json' },
        body: payload ? JSON.stringify(payload) : undefined,
      });
      return { status: response.status, body: await response.json().catch(() => null) };
    },
    [method, `/api${path}`, body],
  );
}

test('a price alert goes off live when a matching copy is listed', async ({ browser }) => {
  const buyer = await (await browser.newContext()).newPage();
  const seller = await (await browser.newContext()).newPage();
  await logIn(buyer, 'groovegarden'); // no wanted ad of their own on this pressing
  await logIn(seller, 'paperlantern');

  // On the demo market NM copies sell from $24 and the best NM wanted ad pays $22: an alert
  // at $23.50 waits, and a copy listed at $23 neither sells at once nor misses the alert.
  await buyer.goto(`/release/${RELEASE}`);
  const alerts = buyer.getByRole('region', { name: 'Price alerts' });
  await alerts.getByLabel('Grade').selectOption('7');
  await alerts.getByLabel('Price ($)').fill('23.50');
  await alerts.getByRole('button', { name: 'Set alert' }).click();
  await expect(alerts.getByText('Alert set. We’ll tell you when it happens.')).toBeVisible();
  await expect(alerts.getByText('A NM or better copy listed at $23.50 or less.')).toBeVisible();
  await expect(buyer.getByRole('link', { name: 'Notices', exact: true })).toBeVisible();

  // The seller lists a NM copy for $23 from their own browser.
  await seller.goto('/room');
  const copy = await api(seller, 'POST', '/crate', {
    releaseId: RELEASE,
    grade: 7,
    sleeveGrade: 7,
  });
  expect(copy.status).toBe(201);
  const ad = await api(seller, 'POST', '/orders', {
    side: 'ask',
    copyId: copy.body.copy.id,
    price: '23.00',
  });
  expect(ad.status).toBe(201);

  // The buyer hears about it without reloading.
  await expect(buyer.getByRole('link', { name: 'Notices, 1 unread' })).toBeVisible();
  await expect(alerts.getByText('Went off')).toBeVisible();

  await buyer.getByRole('link', { name: 'Notices, 1 unread' }).click();
  await expect(
    buyer.getByText(/Price alert: a NM copy of .* is for sale at \$23\.00\./),
  ).toBeVisible();
  // Seeing them marks them read.
  await expect(buyer.getByRole('link', { name: 'Notices', exact: true })).toBeVisible();
});
