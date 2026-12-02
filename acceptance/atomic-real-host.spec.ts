import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { before, createFromCatalog, waitForSynced } from './test-utils';

// Executed by the shared real Atomic host workflow, not the local mock smoke suite.
test('Litewrite saves and reopens notes on a real Atomic host', async ({ page }) => {
  test.setTimeout(240_000);
  await before({ page });
  await createFromCatalog(page, 'App');
  const frame = page.frameLocator('iframe[title="App"]');
  await expect(frame.getByRole('button', { name: 'Add an item' })).toBeVisible({ timeout: 60_000 });
  const bundlePath = process.env.APP_BUNDLE;
  if (!bundlePath) throw new Error('APP_BUNDLE is required');
  await page.evaluate(async (source) => {
    const store = window.store;
    const subject = new URL(location.href).searchParams.get('subject');
    if (!subject) throw new Error('Missing app subject');
    const app = await store.getResource(subject);
    for (const value of Object.values(app.getPropVals())) {
      if (typeof value !== 'string' || !value.includes(':')) continue;
      const child = await store.getResource(value).catch(() => undefined);
      if (!child) continue;
      const property = Object.entries(child.getPropVals()).find(
        ([, v]) => typeof v === 'string' && v.includes('export async function view'),
      )?.[0];
      if (!property) continue;
      await child.set(property, source);
      await child.save();
      return;
    }
    throw new Error('Could not find app entry point');
  }, readFileSync(bundlePath, 'utf8'));
  await waitForSynced(page);
  await page.reload();
  const editor = frame.locator('#editor');
  await expect(editor).toBeEnabled({ timeout: 90_000 });
  await expect(frame.locator('#remotestorage-connect')).toBeHidden();
  const first = 'Real Atomic note <b>literal HTML</b>';
  const second = 'Second real Atomic note';
  await editor.fill(first);
  await expect(frame.getByRole('status')).toHaveText('Saved to Atomic');
  await expect(frame.locator('.highlights b')).toHaveCount(0);
  await frame.locator('#add').click();
  await editor.fill(second);
  await expect(frame.getByRole('status')).toHaveText('Saved to Atomic');
  await waitForSynced(page);
  await page.reload();
  await expect(editor).toBeEnabled({ timeout: 90_000 });
  await frame.locator('#entries .item').filter({ hasText: first }).click();
  await expect(editor).toHaveValue(first);
  await frame.locator('#entries .item').filter({ hasText: second }).click();
  await expect(editor).toHaveValue(second);
});
