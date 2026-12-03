import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { buildPdf, idCardSlots, ID_CARD_LONG_MM } from '../src/core/pdf';
import { ORDER_PRESETS, parseOrder, rearrangePdf } from '../src/core/rearrange';
import { signBox, signedPages, SIGN_WIDTH } from '../src/core/sign';

async function numbered(n: number): Promise<Uint8Array> {
  const d = await PDFDocument.create();
  for (let i = 1; i <= n; i++) d.addPage([100 + i, 200]); // the width tells the page apart
  return d.save();
}
const widths = async (b: Uint8Array) => (await PDFDocument.load(b)).getPages().map((p) => Math.round(p.getWidth()));

describe('page order', () => {
  it('reads orders, repeats, backwards ranges and open ends', () => {
    expect(parseOrder('3, 1, 2', 5)).toEqual({ pages: [2, 0, 1] });
    expect(parseOrder('2-4', 5)).toEqual({ pages: [1, 2, 3] });
    expect(parseOrder('5-3', 5)).toEqual({ pages: [4, 3, 2] });
    expect(parseOrder('1 1 2', 5)).toEqual({ pages: [0, 0, 1] });
    expect(parseOrder('4-', 5)).toEqual({ pages: [3, 4] });
  });
  it('explains what is wrong instead of guessing', () => {
    expect(parseOrder('', 5)).toHaveProperty('error');
    expect(parseOrder('0', 5)).toHaveProperty('error');
    expect(parseOrder('6', 5)).toMatchObject({ error: expect.stringContaining('5 pages') });
    expect(parseOrder('a', 5)).toMatchObject({ error: expect.stringContaining('"a"') });
  });
  it('has presets for reverse, odd and even', () => {
    expect(parseOrder(ORDER_PRESETS.reverse(4), 4)).toEqual({ pages: [3, 2, 1, 0] });
    expect(parseOrder(ORDER_PRESETS.odd(5), 5)).toEqual({ pages: [0, 2, 4] });
    expect(parseOrder(ORDER_PRESETS.even(5), 5)).toEqual({ pages: [1, 3] });
    expect(ORDER_PRESETS.reverse(1)).toBe('1');
  });
  it('rearranges, drops, repeats and turns pages without touching their content', async () => {
    const src = await numbered(4);
    expect(await widths(await rearrangePdf(src, [3, 0, 0, 2]))).toEqual([104, 101, 101, 103]);
    const turned = await PDFDocument.load(await rearrangePdf(src, [0, 1], 90));
    expect(turned.getPages().map((p) => p.getRotation().angle)).toEqual([90, 90]);
    const again = await PDFDocument.load(await rearrangePdf(await turned.save(), [0], 270));
    expect(again.getPage(0).getRotation().angle).toBe(0); // 90 + 270 wraps round
    await expect(rearrangePdf(src, [])).rejects.toThrow();
  });
});

describe('signature placement', () => {
  it('picks the pages to sign', () => {
    expect([...signedPages('last', 4)]).toEqual([3]); expect([...signedPages('first', 4)]).toEqual([0]);
    expect([...signedPages('all', 3)]).toEqual([0, 1, 2]); expect(signedPages('none', 3).size).toBe(0); expect(signedPages('last', 0).size).toBe(0);
  });
  it('puts it near the bottom, inside the page, at the chosen side and size', () => {
    for (const place of ['left', 'center', 'right'] as const) for (const size of ['small', 'medium', 'large'] as const) {
      const b = signBox(place, size, 1000, 1400, 3);
      expect(b.w).toBeCloseTo(1000 * SIGN_WIDTH[size]); expect(b.w / b.h).toBeCloseTo(3);
      expect(b.x).toBeGreaterThanOrEqual(59); expect(b.x + b.w).toBeLessThanOrEqual(941); expect(b.y + b.h).toBeLessThanOrEqual(1400 - 84 + 0.001); expect(b.y).toBeGreaterThan(1000);
    }
    expect(signBox('left', 'medium', 1000, 1400, 3).x).toBeLessThan(signBox('center', 'medium', 1000, 1400, 3).x);
    expect(signBox('center', 'medium', 1000, 1400, 3).x).toBeLessThan(signBox('right', 'medium', 1000, 1400, 3).x);
  });
  it('never makes a very tall signature taller than a fifth of the page', () => {
    const b = signBox('right', 'large', 1000, 1000, 0.5);
    expect(b.h).toBeLessThanOrEqual(200.001); expect(b.w / b.h).toBeCloseTo(0.5);
  });
});

describe('ID card sheet', () => {
  const mm = 72 / 25.4;
  it('prints two cards to an A4 sheet at 85.6 mm on the long side, front above back, centred', () => {
    const [a, b] = idCardSlots([{ width: 1600, height: 1000 }, { width: 1600, height: 1000 }]);
    expect(a.w / mm).toBeCloseTo(ID_CARD_LONG_MM); expect(a.h / mm).toBeCloseTo(ID_CARD_LONG_MM * 0.625);
    expect(a.x).toBeCloseTo((a.pageW - a.w) / 2); expect(b.y + b.h).toBeLessThan(a.y); // the second is below the first
    expect(a.y + a.h).toBeLessThan(a.pageH); expect(b.y).toBeGreaterThan(0);
  });
  it('starts a new sheet every second card and measures a portrait card by its long side', () => {
    const s = idCardSlots([{ width: 1000, height: 1600 }, { width: 1600, height: 1000 }, { width: 1600, height: 1000 }]);
    expect(s[0].h / mm).toBeCloseTo(ID_CARD_LONG_MM); expect(s[2].y).toBeCloseTo(idCardSlots([{ width: 1600, height: 1000 }])[0].y);
  });
  it('builds one A4 page per two cards', async () => {
    const jpeg = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='), (c) => c.charCodeAt(0));
    const pages = Array.from({ length: 3 }, () => ({ jpeg, width: 1600, height: 1000 }));
    const doc = await PDFDocument.load(await buildPdf(pages, 'idcard', 't'));
    expect(doc.getPageCount()).toBe(2); expect(Math.round(doc.getPage(0).getWidth())).toBe(595);
  });
});
