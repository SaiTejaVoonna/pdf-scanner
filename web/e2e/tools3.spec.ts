import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { pagePng } from './helpers';

const JPEG = new Uint8Array(Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64')); // a plain array: a small Buffer shares a pool, which the PDF library cannot read

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('pdf-scanner.auto', 'off'); localStorage.setItem('pdf-scanner.tip-keep', '1'); } catch { /* ignore */ } });
  await page.goto('/');
});

async function openTool(page: Page, name: string) {
  await page.getByRole('button', { name: 'Tools', exact: true }).click();
  await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
  return page.getByRole('dialog', { name });
}
const bytesOf = async (dl: import('@playwright/test').Download) => readFileSync((await dl.path())!);
/** Width and height from the first JPEG start-of-frame marker. */
function jpegSize(b: Buffer): [number, number] {
  for (let i = 2; i < b.length - 9;) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m >= 0xc0 && m <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; i += 2 + b.readUInt16BE(i + 2); }
  throw new Error('no frame');
}
async function importImages(page: Page, count: number) {
  await page.setInputFiles('input[type=file][multiple]:not([accept*=pdf])', Array.from({ length: count }, (_, i) => ({ name: `scan-${i + 1}.png`, mimeType: 'image/png', buffer: pagePng() })));
  await expect(page.getByRole('list', { name: 'Pages' }).locator('li')).toHaveCount(count);
}

test('Passport photo: exact pixels for one photo, and a print sheet', async ({ page }) => {
  const dlg = await openTool(page, 'Passport photo');
  await dlg.locator('input[type=file]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: pagePng(900, 1200) });
  await expect(dlg.getByLabel('Zoom')).toBeVisible();
  await dlg.getByLabel('Zoom').fill('1.5');
  let [dl] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Make photo' }).click()]);
  expect(jpegSize(await bytesOf(dl))).toEqual([413, 531]);
  await expect(dlg.getByAltText('The saved photo')).toBeVisible();
  await expect(dlg.getByRole('status')).toContainText(/bytes/);
  await dlg.getByRole('radio', { name: '50 KB' }).click();
  [dl] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Make photo' }).click()]);
  expect((await bytesOf(dl)).length).toBeLessThanOrEqual(50_000);
  await dlg.getByRole('radio', { name: '2 × 2' }).or(dlg.getByRole('radio', { name: 'Visa 2×2 in' })).click();
  await expect(dlg.getByLabel('Width')).toHaveValue('2');
  await dlg.getByRole('radio', { name: 'Passport 35×45 mm' }).click();
  await dlg.getByRole('radio', { name: 'No limit' }).click();
  // A size in pixels only has no size on paper, so print sheets disappear for it.
  await dlg.getByRole('radio', { name: 'Photo 200×230 px' }).click();
  await expect(dlg.getByRole('radio', { name: '4×6 inch sheet' })).toBeHidden();
  await dlg.getByRole('radio', { name: 'Passport 35×45 mm' }).click();
  await dlg.getByRole('radio', { name: '4×6 inch sheet' }).click();
  [dl] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Make photo' }).click()]);
  expect(jpegSize(await bytesOf(dl))).toEqual([1200, 1800]);
  await expect(dlg.getByRole('status')).toContainText('6 photos');
});

test('PDF to photos saves the stored picture of each page, and says when there is none', async ({ page }) => {
  const doc = await PDFDocument.create(); const img = await doc.embedJpg(JPEG);
  for (let i = 0; i < 2; i++) doc.addPage([200, 300]).drawImage(img, { x: 0, y: 0, width: 200, height: 300 });
  doc.addPage([200, 300]);
  const dlg = await openTool(page, 'PDF to photos');
  await dlg.locator('input[type=file]').setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) });
  await expect(dlg.getByRole('status')).toContainText('2 photos found');
  await expect(dlg.getByRole('status')).toContainText('no photo');
  const [dl] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Save 2 photos in a ZIP' }).click()]);
  expect(dl.suggestedFilename()).toBe('scan-photos.zip');
  const text = await PDFDocument.create(); text.addPage();
  await dlg.locator('input[type=file]').setInputFiles({ name: 'text.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await text.save()) });
  await expect(dlg.getByRole('status')).toContainText('No photos found');
});

test('PDF details can be edited and removed', async ({ page }) => {
  const doc = await PDFDocument.create(); doc.addPage(); doc.setTitle('Secret plans'); doc.setAuthor('Me');
  const dlg = await openTool(page, 'PDF details');
  await dlg.locator('input[type=file]').setInputFiles({ name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) });
  await expect(dlg.getByLabel('Title')).toHaveValue('Secret plans');
  await dlg.getByLabel('Title').fill('Fresh title');
  let [dl] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Save details' }).click()]);
  expect((await PDFDocument.load(await bytesOf(dl))).getTitle()).toBe('Fresh title');
  [dl] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Remove all details' }).click()]);
  const clean = await PDFDocument.load(await bytesOf(dl), { updateMetadata: false });
  expect(clean.getTitle()).toBeUndefined(); expect(clean.getAuthor()).toBeUndefined();
  await expect(dlg.getByLabel('Title')).toHaveValue('');
});

test('Fill form fills a fillable PDF, and says so when a PDF is not a form', async ({ page }) => {
  const doc = await PDFDocument.create(); const p = doc.addPage([300, 300]);
  doc.getForm().createTextField('Full name').addToPage(p, { x: 10, y: 250, width: 200, height: 20 });
  doc.getForm().createCheckBox('Agree').addToPage(p, { x: 10, y: 200, width: 20, height: 20 });
  const dlg = await openTool(page, 'Fill form');
  await dlg.locator('input[type=file]').setInputFiles({ name: 'form.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) });
  await expect(dlg.getByRole('status')).toContainText('2 fields');
  await dlg.getByLabel('Full name').fill('Asha Rao');
  await dlg.getByLabel('Agree').check();
  const [dl] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Save filled form' }).click()]);
  const filled = await PDFDocument.load(await bytesOf(dl));
  expect(filled.getForm().getTextField('Full name').getText()).toBe('Asha Rao'); expect(filled.getForm().getCheckBox('Agree').isChecked()).toBe(true);
  const plain = await PDFDocument.create(); plain.addPage();
  await dlg.locator('input[type=file]').setInputFiles({ name: 'plain.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await plain.save()) });
  await expect(dlg.getByRole('status')).toContainText('no fillable fields');
});

test('Make PDF can number pages, add a watermark and a stamp, and put four pictures on a sheet', async ({ page }) => {
  await importImages(page, 5);
  const open = async () => { await page.getByRole('button', { name: /Make PDF|Save changes/ }).click(); const d = page.getByRole('dialog', { name: 'Export PDF' }); await d.getByText('More options').click(); return d; };
  const make = async (d: ReturnType<Page['getByRole']>) => { const [dl] = await Promise.all([page.waitForEvent('download'), d.getByRole('button', { name: 'Create PDF' }).click()]); return bytesOf(dl); };
  let dlg = await open();
  const plain = await make(dlg);
  await dlg.getByRole('button', { name: 'Keep scanning' }).click();
  dlg = await open();
  await dlg.getByRole('radio', { name: 'Page 1 of 3' }).click();
  await dlg.getByLabel('Watermark').fill('For admission only');
  await dlg.getByLabel('Stamp text').fill('Self attested');
  await expect(dlg.getByRole('radio', { name: 'Bottom right' })).toBeVisible(); // the place chips appear for a stamp
  const marked = await make(dlg);
  expect((await PDFDocument.load(marked)).getPageCount()).toBe(5);
  expect(marked.equals(plain)).toBe(false);
  await dlg.getByRole('button', { name: 'Keep scanning' }).click();
  dlg = await open();
  await dlg.getByRole('radio', { name: '4 per page' }).click();
  expect((await PDFDocument.load(await make(dlg))).getPageCount()).toBe(2);
});

test('Resize photo: rotate on the preview and save as WebP', async ({ page }) => {
  const dlg = await openTool(page, 'Resize photo');
  await dlg.locator('input[type=file]').setInputFiles({ name: 'p.png', mimeType: 'image/png', buffer: pagePng(600, 800) });
  await expect(dlg.getByRole('img', { name: 'Preview of the resized photo' })).toBeVisible();
  await expect(dlg.getByText('413 × 531 px')).toBeVisible();
  await dlg.getByRole('radio', { name: 'Just make it smaller' }).click();
  await expect(dlg.getByText('600 × 800 px')).toBeVisible();
  await dlg.getByRole('button', { name: 'Rotate right' }).click();
  await expect(dlg.getByText('800 × 600 px')).toBeVisible(); // the preview shows the turned photo
  await dlg.getByRole('radio', { name: 'Original' }).click();
  await dlg.getByRole('radio', { name: 'WebP' }).click();
  await dlg.getByRole('button', { name: 'Resize', exact: true }).click();
  await expect(dlg.getByRole('list', { name: 'Resized images' }).locator('li').first()).toContainText('800×600');
  await expect(dlg.getByAltText('Preview of p-resized.webp')).toBeVisible();
  await expect(dlg.getByRole('button', { name: /Download p-resized\.webp/ })).toBeVisible();
});

test('Combine PDFs shows the first page of each file', async ({ page }) => {
  const a = await PDFDocument.create(); a.addPage([200, 300]);
  const b = await PDFDocument.create(); b.addPage([200, 300]); b.addPage([200, 300]);
  const dlg = await openTool(page, 'Combine PDFs');
  await dlg.locator('input[type=file]').setInputFiles([{ name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await a.save()) }, { name: 'b.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await b.save()) }]);
  await expect(dlg.locator('.cb-thumb')).toHaveCount(2);
  const [dl] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: /Combine/ }).click()]);
  expect((await PDFDocument.load(await bytesOf(dl))).getPageCount()).toBe(3);
});
