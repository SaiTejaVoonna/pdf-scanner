import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { pagePng } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('pdf-scanner.auto', 'off'); localStorage.removeItem('pdf-scanner.signature'); } catch { /* ignore */ } });
  await page.goto('/');
});

async function importImages(page: Page, count: number) {
  await page.setInputFiles('input[type=file][multiple]:not([accept*=pdf])', Array.from({ length: count }, (_, i) => ({ name: `scan-${i + 1}.png`, mimeType: 'image/png', buffer: pagePng() })));
  await expect(page.getByRole('list', { name: 'Pages' }).locator('li')).toHaveCount(count);
}
const exportDialog = (page: Page) => page.getByRole('dialog', { name: 'Export PDF' });
async function makePdf(page: Page): Promise<Buffer> {
  const [dl] = await Promise.all([page.waitForEvent('download'), exportDialog(page).getByRole('button', { name: 'Create PDF' }).click()]);
  return readFileSync((await dl.path())!);
}

test('Rearrange pages: look at the pages, move, copy, remove, turn and add a blank one', async ({ page }) => {
  const doc = await PDFDocument.create(); for (let i = 1; i <= 4; i++) doc.addPage([100 + i, 300]);
  await page.getByRole('button', { name: 'Tools', exact: true }).click();
  await page.getByRole('button', { name: /^Rearrange pages/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Rearrange pages' });
  await dlg.locator('input[type=file]').setInputFiles({ name: 'book.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) });
  const cards = dlg.getByRole('list', { name: 'Pages' }).locator('li');
  await expect(cards).toHaveCount(4);
  await dlg.getByRole('button', { name: 'Reverse' }).click();            // 4 3 2 1
  await dlg.getByRole('button', { name: 'Remove page 1' }).click();      // 3 2 1
  await dlg.getByRole('button', { name: 'Copy page 1' }).click();        // 3 3 2 1
  await dlg.getByRole('button', { name: 'Rotate page 1 right' }).click();
  await dlg.getByRole('button', { name: 'Move page 3 earlier' }).click(); // 3 2 3 1
  await dlg.getByRole('button', { name: 'Add blank page' }).click();      // 3 2 3 1 blank
  await expect(cards).toHaveCount(5);
  const [dl] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Save' }).click()]);
  expect(dl.suggestedFilename()).toBe('book-rearranged.pdf');
  const out = await PDFDocument.load(readFileSync((await dl.path())!));
  expect(out.getPages().map((p) => Math.round(p.getWidth()))).toEqual([103, 102, 103, 101, 101]);
  expect(out.getPages().map((p) => p.getRotation().angle)).toEqual([90, 0, 0, 0, 0]);
  await dlg.getByRole('button', { name: 'Start over' }).click();
  await expect(cards).toHaveCount(4);
});

test('ID card sheet puts two pages on each A4 sheet', async ({ page }) => {
  await importImages(page, 3);
  await page.getByRole('button', { name: /Make PDF/ }).click();
  const dlg = exportDialog(page);
  await dlg.getByText('More options').click();
  await dlg.getByRole('radio', { name: 'ID card sheet' }).click();
  const out = await PDFDocument.load(await makePdf(page));
  expect(out.getPageCount()).toBe(2);
  expect(Math.round(out.getPage(0).getWidth())).toBe(595); expect(Math.round(out.getPage(0).getHeight())).toBe(842);
});

test('a drawn signature is kept on this device and stamped on the chosen pages', async ({ page }) => {
  await importImages(page, 2);
  await page.getByRole('button', { name: /Make PDF/ }).click();
  let dlg = exportDialog(page);
  await dlg.getByText('More options').click();
  const plain = await makePdf(page);
  await dlg.getByRole('button', { name: 'Keep scanning' }).click();

  await page.getByRole('button', { name: /Make PDF|Save changes/ }).click();
  dlg = exportDialog(page);
  await dlg.getByText('More options').click();
  await dlg.getByRole('button', { name: 'Draw signature' }).click();
  const pad = page.getByRole('dialog', { name: 'Draw signature' }).getByLabel('Draw your signature here');
  await page.getByRole('dialog', { name: 'Draw signature' }).getByRole('button', { name: 'Use signature' }).click();
  await expect(page.getByText('Draw your signature first.')).toBeVisible();
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + 90); await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + 30 + i * 18, box.y + 90 + Math.sin(i) * 30);
  await page.mouse.up();
  await page.getByRole('dialog', { name: 'Draw signature' }).getByRole('button', { name: 'Use signature' }).click();
  await expect(dlg.getByRole('radio', { name: 'Last page' })).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => localStorage.getItem('pdf-scanner.signature'))).toMatch(/^data:image\/png/);
  const signed = await makePdf(page);
  expect((await PDFDocument.load(signed)).getPageCount()).toBe(2);
  expect(signed.equals(plain)).toBe(false); // the signature added ink to the last page

  // It is remembered: the next sheet already has it, and it can be deleted.
  await dlg.getByRole('button', { name: 'Keep scanning' }).click();
  await page.getByRole('button', { name: /Make PDF|Save changes/ }).click();
  dlg = exportDialog(page);
  await dlg.getByText('More options').click();
  await expect(dlg.getByAltText('Your saved signature')).toBeVisible();
  await dlg.getByRole('button', { name: 'Draw again' }).click();
  await page.getByRole('dialog', { name: 'Draw signature' }).getByRole('button', { name: 'Delete saved signature' }).click();
  expect(await page.evaluate(() => localStorage.getItem('pdf-scanner.signature'))).toBeNull();
  await expect(dlg.getByAltText('Your saved signature')).toBeHidden();
});
