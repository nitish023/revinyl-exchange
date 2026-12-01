/**
 * Part 21 in a real browser: make an API key in the Listening Room, then trade with it from
 * a program (this test process, using tools/trader/client.js), and watch the ad appear on
 * the pressing's page live.
 */
import { expect, test } from '@playwright/test';
import { createTrader } from '../tools/trader/client.js';
import { logIn } from './helpers.js';

const RELEASE = 249504;

test('a key made on the website trades from a program, and the site shows it live', async ({
  page,
  baseURL,
}) => {
  await logIn(page, 'harbormaster');
  await page.goto('/room');
  const keys = page.getByRole('region', { name: 'Trading API keys' });
  await keys.getByLabel('Name').fill('e2e bot');
  await keys.getByRole('button', { name: 'Make the key' }).click();
  const secret = keys.locator('.api-secret');
  await expect(secret).toContainText('can’t be shown again');
  const privateKey = await secret.locator('pre').textContent();
  const keyId = await secret.locator('code').textContent();

  // Somewhere else entirely, a program signs requests with it.
  const trader = createTrader({ baseUrl: baseURL, keyId, privateKey });
  const { wallet } = await trader.get('/api/wallet');
  expect(Number(wallet.cash)).toBeGreaterThan(0);

  await page.goto(`/release/${RELEASE}`);
  await expect(page.getByText('Live: new ads appear as they’re placed')).toBeVisible();
  await trader.post('/api/orders', {
    side: 'bid',
    releaseId: RELEASE,
    price: '3.33',
    minGrade: 3,
    note: 'Placed by a program',
  });
  // The page never reloads: the ad arrives over the live connection.
  await expect(page.getByText('Placed by a program')).toBeVisible();

  // Back on the website, the key shows it was used, and revoking it stops the program.
  await page.goto('/room');
  await expect(keys.getByText(/last used/)).toBeVisible();
  await keys.getByRole('button', { name: 'Revoke' }).click();
  await keys.getByRole('button', { name: 'Revoke: sure?' }).click();
  await expect(keys.getByText(/^Revoked/)).toBeVisible();
  await expect(trader.get('/api/wallet')).rejects.toMatchObject({ code: 'UNKNOWN_KEY' });
});
