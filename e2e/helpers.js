/**
 * Shared steps for the browser tests. The demo traders come from the seed
 * (server/src/db/seed.js), all with the password "password123".
 */
import { expect } from '@playwright/test';

export const DEMO_PASSWORD = 'password123';

/** Log in through the form, as a person would, and wait for the masthead to say so. */
export async function logIn(page, name, password = DEMO_PASSWORD) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(`${name}@example.com`);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('link', { name: 'Listening Room' })).toBeVisible();
}
