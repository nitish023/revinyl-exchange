/**
 * Part 23: the whole life of a trade, in a real browser, by two people who just signed up:
 * one adds a copy and lists it, the other sees the ad appear live and buys it, the seller
 * ships, the buyer says it arrived, and both statements show the money, fee and all.
 */
import { expect, test } from '@playwright/test';

const RELEASE = 249504;
const PASSWORD = 'blue train 1957';

async function signUp(page, name) {
  await page.goto('/register');
  await page.getByLabel('Email').fill(`${name}@example.com`);
  await page.getByLabel('Display name').fill(name);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('link', { name: 'Listening Room' })).toBeVisible();
}

test('sign up, list, buy live, ship, receive, and the statements add up', async ({ browser }) => {
  const stamp = Date.now().toString(36).slice(-6);
  const seller = await (await browser.newContext()).newPage();
  const buyer = await (await browser.newContext()).newPage();
  await signUp(seller, `seller_${stamp}`);
  await signUp(buyer, `buyer_${stamp}`);

  // The buyer is already looking at the pressing when the ad goes up.
  await buyer.goto(`/release/${RELEASE}`);
  await expect(buyer.getByText('Live: new ads appear as they’re placed')).toBeVisible();

  // The seller adds a Mint copy to their crate and lists it for $35 (above every wanted ad,
  // so it waits for a buyer instead of selling at once).
  await seller.goto(`/release/${RELEASE}`);
  const crateForm = seller.getByRole('form', { name: 'Add a copy to your crate' });
  await crateForm.getByLabel('Record grade').selectOption('8');
  await crateForm.getByLabel('Sleeve', { exact: true }).selectOption('8');
  await crateForm.getByLabel('Headline').fill(`Sealed ${stamp}`);
  await crateForm.getByRole('button', { name: 'Add to my crate' }).click();
  // The new copy is offered in the sell form beside it.
  const sellForm = seller.getByRole('form', { name: 'Sell your copy' });
  await expect(sellForm.getByLabel('Copy', { exact: true })).toBeVisible();
  await sellForm.getByLabel('Asking price ($)').fill('35.00');
  await sellForm.getByRole('button', { name: 'Run my FOR SALE ad' }).click();

  // The buyer sees it arrive without reloading, and buys it.
  const ad = buyer.locator('article', { hasText: `SEALED ${stamp.toUpperCase()}` });
  await expect(ad).toBeVisible();
  await ad.getByRole('button', { name: 'Buy this copy' }).click();
  await ad.getByRole('button', { name: 'Pay $35.00?' }).click();
  await expect(
    buyer.getByText('Bought for $35.00. It’s in your Listening Room until the seller ships it.'),
  ).toBeVisible();

  // The seller ships from the Listening Room; the buyer says it arrived.
  await seller.goto('/room');
  await seller.getByRole('button', { name: 'Ship it' }).click();
  await expect(seller.getByText('Marked as shipped. The buyer will check it.')).toBeVisible();
  await buyer.goto('/room');
  await buyer.getByRole('button', { name: 'It arrived' }).click();
  // Paying out can't be undone, so it asks first.
  await buyer.getByRole('button', { name: 'Pay the seller $35.00?' }).click();
  await expect(
    buyer.getByText('Done. The seller has been paid $35.00 and the record is yours.'),
  ).toBeVisible();

  // The buyer paid $35; the seller got $35 less 12% (9% + 3%), so $30.80.
  const statement = (page) => page.getByRole('region', { name: 'Your statement' });
  await expect(statement(buyer).getByText('−$35.00')).toBeVisible();
  await seller.reload();
  await expect(statement(seller).getByText('+$30.80')).toBeVisible();
});
