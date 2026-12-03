import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { fillFields, listFields } from '../src/core/forms';
import { isPlain, NO_MARKS, pageNumberText } from '../src/core/marks';
import { cropRect, mmToPx, PHOTO_SIZES, sheetPositions } from '../src/core/passport';
import { buildPdf, gridSlots, GRIDS } from '../src/core/pdf';
import { extractPhotos } from '../src/core/pdfimages';
import { readInfo, stripInfo, writeInfo } from '../src/core/pdfinfo';
import { BLANK, parseOrder, rearrangePdf } from '../src/core/rearrange';

const JPEG = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='), (c) => c.charCodeAt(0));

describe('PDF to photos', () => {
  it('takes the stored JPEG of each page and lists the pages that have none', async () => {
    const pdf = await buildPdf([{ jpeg: JPEG, width: 1, height: 1 }, { jpeg: JPEG, width: 1, height: 1 }], 'a4', 't');
    const doc = await PDFDocument.load(pdf); doc.insertPage(1, [200, 200]); // a text-only page in the middle
    const r = await extractPhotos(await doc.save());
    expect(r.photos.map((p) => p.page)).toEqual([0, 2]); expect(r.skipped).toEqual([1]);
    expect([...r.photos[0].jpeg]).toEqual([...JPEG]); expect(r.photos[0].width).toBe(1);
  });
});

describe('PDF details', () => {
  it('reads, changes and removes the details', async () => {
    const d = await PDFDocument.create(); d.addPage(); d.setTitle('Old'); d.setAuthor('Someone'); d.setProducer('Tool');
    const bytes = await d.save();
    expect(await readInfo(bytes)).toMatchObject({ title: 'Old', author: 'Someone', producer: 'Tool', pages: 1 });
    const changed = await readInfo(await writeInfo(bytes, { title: 'New title', author: '' }));
    expect(changed).toMatchObject({ title: 'New title', author: '', producer: 'Tool' });
    expect(await readInfo(await writeInfo(bytes, { title: 'Ünïcode ✓' }))).toMatchObject({ title: 'Ünïcode ✓' });
    const clean = await readInfo(await stripInfo(bytes));
    expect(clean).toMatchObject({ title: '', author: '', creator: '', producer: '', pages: 1 });
  });
});

describe('fillable forms', () => {
  async function form(): Promise<Uint8Array> {
    const d = await PDFDocument.create(); const p = d.addPage([300, 300]); const f = d.getForm();
    f.createTextField('Full name').addToPage(p, { x: 10, y: 250, width: 200, height: 20 });
    f.createCheckBox('Agree').addToPage(p, { x: 10, y: 200, width: 20, height: 20 });
    const dd = f.createDropdown('City'); dd.addOptions(['Pune', 'Delhi']); dd.addToPage(p, { x: 10, y: 150, width: 100, height: 20 });
    return d.save();
  }
  it('lists the fields and fills them', async () => {
    const bytes = await form();
    expect((await listFields(bytes)).map((f) => [f.name, f.kind])).toEqual([['Full name', 'text'], ['Agree', 'check'], ['City', 'choice']]);
    const r = await fillFields(bytes, { 'Full name': 'Asha', Agree: true, City: 'Delhi' }, false);
    expect(r.failed).toEqual([]);
    expect(await listFields(r.bytes)).toMatchObject([{ value: 'Asha' }, { value: true }, { value: 'Delhi' }]);
    const locked = await fillFields(bytes, { 'Full name': 'Asha' }, true);
    expect(await listFields(locked.bytes)).toEqual([]); // flattened: the answers are part of the page now
  });
  it('reports a field it cannot fill, and says a plain PDF has no fields', async () => {
    expect((await fillFields(await form(), { Missing: 'x' }, false)).failed).toEqual(['Missing']);
    const plain = await PDFDocument.create(); plain.addPage();
    expect(await listFields(await plain.save())).toEqual([]);
  });
});

describe('passport photo', () => {
  it('converts millimetres to pixels at 300 dpi', () => { expect(mmToPx(35)).toBe(413); expect(mmToPx(45)).toBe(531); });
  it('cuts the biggest frame of the right shape, zooms in, and stays inside the picture', () => {
    const a = 35 / 45;
    const full = cropRect(2000, 1000, a, 1, 0.5, 0.5); expect(full.sh).toBe(1000); expect(full.sw / full.sh).toBeCloseTo(a);
    const wide = cropRect(1000, 2000, a, 1, 0.5, 0.5); expect(wide.sw).toBe(1000); expect(wide.sx).toBe(0);
    const zoomed = cropRect(2000, 1000, a, 2, 0.5, 0.5); expect(zoomed.sh).toBeCloseTo(500);
    const edge = cropRect(2000, 1000, a, 2, 0, 0); expect(edge.sx).toBe(0); expect(edge.sy).toBe(0);
    const far = cropRect(2000, 1000, a, 2, 1, 1); expect(far.sx + far.sw).toBeLessThanOrEqual(2000.0001); expect(far.sy + far.sh).toBeLessThanOrEqual(1000.0001);
  });
  it('fits 6 photos on a 4x6 print and 30 on A4, none overlapping or off the sheet', () => {
    const s = PHOTO_SIZES[0];
    const six = sheetPositions('p4x6', s.w, s.h), a4 = sheetPositions('a4', s.w, s.h);
    expect(six).toHaveLength(6); expect(a4).toHaveLength(30);
    for (const p of six) { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x + s.w).toBeLessThanOrEqual(101.6); expect(p.y + s.h).toBeLessThanOrEqual(152.4); }
    expect(sheetPositions('p4x6', 200, 200)).toEqual([]);
  });
});

describe('page marks and several per page', () => {
  it('writes page numbers two ways', () => {
    expect(pageNumberText('none', 0, 3)).toBe(''); expect(pageNumberText('plain', 1, 3)).toBe('2'); expect(pageNumberText('of', 2, 3)).toBe('Page 3 of 3');
    expect(isPlain(NO_MARKS)).toBe(true); expect(isPlain({ ...NO_MARKS, stamp: ' ' })).toBe(true); expect(isPlain({ ...NO_MARKS, watermark: 'x' })).toBe(false);
  });
  it('lays out 2, 4 and 6 pictures per A4 sheet, inside the margins, in reading order', () => {
    for (const k of ['grid2', 'grid4', 'grid6'] as const) {
      const n = GRIDS[k].cols * GRIDS[k].rows, slots = gridSlots(Array.from({ length: n + 1 }, () => ({ width: 1000, height: 1500 })), GRIDS[k].cols, GRIDS[k].rows);
      for (const s of slots) { expect(s.x).toBeGreaterThanOrEqual(33); expect(s.x + s.w).toBeLessThanOrEqual(s.pageW - 33); expect(s.y).toBeGreaterThanOrEqual(33); expect(s.y + s.h).toBeLessThanOrEqual(s.pageH - 33); }
      expect(slots[n].y).toBeCloseTo(slots[0].y); // the next sheet starts at the top again
      if (GRIDS[k].cols === 2) expect(slots[1].x).toBeGreaterThan(slots[0].x);
    }
  });
  it('makes one sheet per group when building', async () => {
    const pages = Array.from({ length: 5 }, () => ({ jpeg: JPEG, width: 3, height: 2 }));
    expect((await PDFDocument.load(await buildPdf(pages, 'grid4', 't'))).getPageCount()).toBe(2);
    expect((await PDFDocument.load(await buildPdf(pages, 'grid2', 't'))).getPageCount()).toBe(3);
  });
});

describe('blank pages and trimming', () => {
  it('adds a blank page the size of the one before it, and trims the edges', async () => {
    expect(parseOrder('1, blank, 2, b', 2)).toEqual({ pages: [0, BLANK, 1, BLANK] });
    const d = await PDFDocument.create(); d.addPage([300, 400]); d.addPage([500, 600]);
    const out = await PDFDocument.load(await rearrangePdf(await d.save(), [0, BLANK, 1, BLANK], 0, 10));
    expect(out.getPageCount()).toBe(4);
    expect(out.getPage(1).getSize()).toEqual({ width: 300, height: 400 }); expect(out.getPage(3).getSize()).toEqual({ width: 500, height: 600 });
    const cut = (10 * 72) / 25.4, box = out.getPage(0).getCropBox();
    expect(box.width).toBeCloseTo(300 - 2 * cut); expect(box.x).toBeCloseTo(cut);
    await expect(rearrangePdf(await d.save(), [BLANK])).rejects.toThrow();
  });
});
