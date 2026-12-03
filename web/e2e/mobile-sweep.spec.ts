import { expect, test } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { pagePng } from './helpers';

/** Every tool must fit a small phone: no sideways scrolling, and its main button reachable. */
test.use({ viewport: { width: 360, height: 640 } });
const TOOLS = ['Compress PDF', 'Resize photo', 'Combine PDFs', 'Split PDF', 'Rearrange pages', 'Passport photo', 'PDF to photos', 'Fill form', 'PDF details'];

for (const name of TOOLS) {
  test(`${name} fits a 360 px phone`, async ({ page }) => {
    await page.addInitScript(() => { try { localStorage.setItem('pdf-scanner.tip-keep', '1'); } catch { /* ignore */ } });
    await page.goto('/');
    await page.getByRole('button', { name: 'Tools', exact: true }).click();
    await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
    const dlg = page.getByRole('dialog', { name });
    const doc = await PDFDocument.create(); for (let i = 0; i < 6; i++) doc.addPage([300, 400]);
    const pdf = { name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) };
    if (name === 'Fill form') { const f = await PDFDocument.create(); const p = f.addPage(); for (let i = 0; i < 25; i++) f.getForm().createTextField(`Field ${i + 1}`).addToPage(p, { x: 20, y: 800 - i * 25, width: 200, height: 18 }); pdf.buffer = Buffer.from(await f.save()); }
    if (name === 'Resize photo' || name === 'Passport photo') await dlg.locator('input[type=file]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: pagePng(900, 1200) });
    else await dlg.locator('input[type=file]').setInputFiles(pdf);
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && [...document.querySelectorAll('dialog[open] *')].every((e) => e.getBoundingClientRect().right <= window.innerWidth + 1))).toBe(true);
    const primary = dlg.locator('.row.end .btn.primary:not([hidden])').first();
    await expect(primary).toBeInViewport(); // the sticky bar keeps it in view even on a long page
  });
}
