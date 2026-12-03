import { PDFDocument } from 'pdf-lib';

export type PageSizeName = 'a4' | 'letter' | 'match' | 'idcard' | 'grid2' | 'grid4' | 'grid6';
type Sheet = 'idcard' | 'grid2' | 'grid4' | 'grid6'; // layouts that put several pages on one sheet
export const PAGE_SIZES: { id: PageSizeName; label: string }[] = [
  { id: 'a4', label: 'A4' }, { id: 'letter', label: 'US Letter' }, { id: 'match', label: 'Match image' }, { id: 'idcard', label: 'ID card sheet' },
  { id: 'grid2', label: '2 per page' }, { id: 'grid4', label: '4 per page' }, { id: 'grid6', label: '6 per page' },
];
export type QualityName = 'high' | 'balanced' | 'small' | 'tiny';
/** Longest image side in pixels and JPEG quality (0..1), best quality first. */
export const QUALITIES: { id: QualityName; label: string; maxSide: number; jpeg: number }[] = [
  { id: 'high', label: 'High', maxSide: 2480, jpeg: 0.9 },        // about 300 dpi on A4
  { id: 'balanced', label: 'Balanced', maxSide: 1754, jpeg: 0.8 }, // about 150 dpi
  { id: 'small', label: 'Small file', maxSide: 1240, jpeg: 0.65 }, // about 100 dpi
  { id: 'tiny', label: 'Tiny', maxSide: 900, jpeg: 0.5 },          // about 75 dpi, for upload limits
];

/** Rough PDF structure overhead on top of the embedded JPEGs. */
export const pdfOverheadBytes = (pageCount: number): number => 1500 + 700 * pageCount;

/**
 * The best quality whose estimated size is within `targetBytes`, or null when even the smallest is too big.
 * `sizes` holds the estimated total bytes per quality.
 */
export function pickQualityForTarget(sizes: Partial<Record<QualityName, number>>, targetBytes: number): QualityName | null {
  for (const q of QUALITIES) {
    const size = sizes[q.id];
    if (size !== undefined && size <= targetBytes) return q.id;
  }
  return null;
}

const FIXED: Record<'a4' | 'letter', [number, number]> = { a4: [595.28, 841.89], letter: [612, 792] };
const MATCH_DPI = 150;

export interface Layout { pageW: number; pageH: number; x: number; y: number; w: number; h: number }

/** Page box and image placement: scaled to fit, centred, orientation follows the image. */
export function layout(size: Exclude<PageSizeName, Sheet>, imageW: number, imageH: number): Layout {
  if (size === 'match') {
    const w = (imageW * 72) / MATCH_DPI, h = (imageH * 72) / MATCH_DPI;
    return { pageW: w, pageH: h, x: 0, y: 0, w, h };
  }
  const [a, b] = FIXED[size];
  const landscape = imageW > imageH;
  const pageW = landscape ? b : a, pageH = landscape ? a : b;
  const scale = Math.min(pageW / imageW, pageH / imageH);
  const w = imageW * scale, h = imageH * scale;
  return { pageW, pageH, x: (pageW - w) / 2, y: (pageH - h) / 2, w, h };
}

export interface PageJpeg { jpeg: Uint8Array; width: number; height: number }

const MM = 72 / 25.4;
/** An ID card is 85.6 mm on its long side: it is printed at that size, so a photocopy of the sheet is the right size. */
export const ID_CARD_LONG_MM = 85.6;
const ID_TOP_MM = 40, ID_GAP_MM = 12;

/** Where the cards of an "ID card sheet" go: A4, two cards to a sheet (front above back), centred, at real size. */
export function idCardSlots(sizes: { width: number; height: number }[]): { pageW: number; pageH: number; x: number; y: number; w: number; h: number }[] {
  const [pageW, pageH] = FIXED.a4;
  const long = ID_CARD_LONG_MM * MM;
  let cursor = pageH - ID_TOP_MM * MM;
  return sizes.map((s, i) => {
    const k = long / Math.max(s.width, s.height);
    const w = s.width * k, h = s.height * k;
    if (i % 2 === 0) cursor = pageH - ID_TOP_MM * MM; // a new sheet starts every second card
    const y = cursor - h;
    cursor = y - ID_GAP_MM * MM;
    return { pageW, pageH, x: (pageW - w) / 2, y, w, h };
  });
}

/** Columns and rows of the "several per page" layouts. */
export const GRIDS = { grid2: { cols: 1, rows: 2 }, grid4: { cols: 2, rows: 2 }, grid6: { cols: 2, rows: 3 } } as const;
const GRID_MARGIN_MM = 12, GRID_GAP_MM = 6;

/** Each picture fitted whole into its cell of a cols x rows grid on an A4 sheet; a new sheet after cols x rows pictures. */
export function gridSlots(sizes: { width: number; height: number }[], cols: number, rows: number): { pageW: number; pageH: number; x: number; y: number; w: number; h: number }[] {
  const [pageW, pageH] = FIXED.a4;
  const m = GRID_MARGIN_MM * MM, gap = GRID_GAP_MM * MM;
  const cw = (pageW - 2 * m - gap * (cols - 1)) / cols, ch = (pageH - 2 * m - gap * (rows - 1)) / rows;
  return sizes.map((s, i) => {
    const k = Math.min(cw / s.width, ch / s.height), w = s.width * k, h = s.height * k;
    const cell = i % (cols * rows), col = cell % cols, row = Math.floor(cell / cols);
    const x0 = m + col * (cw + gap), top = pageH - m - row * (ch + gap);
    return { pageW, pageH, x: x0 + (cw - w) / 2, y: top - ch + (ch - h) / 2, w, h };
  });
}

/** Builds a multipage PDF, embedding each JPEG as-is (no re-encoding). */
export async function buildPdf(pages: PageJpeg[], size: PageSizeName, title: string): Promise<Uint8Array> {
  if (pages.length === 0) throw new Error('A PDF needs at least one page');
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setProducer('PDF Scanner');
  doc.setCreator('PDF Scanner');
  if (size === 'idcard' || size === 'grid2' || size === 'grid4' || size === 'grid6') {
    const per = size === 'idcard' ? 2 : GRIDS[size].cols * GRIDS[size].rows;
    const slots = size === 'idcard' ? idCardSlots(pages) : gridSlots(pages, GRIDS[size].cols, GRIDS[size].rows);
    let sheet = null as ReturnType<typeof doc.addPage> | null;
    for (let i = 0; i < pages.length; i++) {
      if (i % per === 0) sheet = doc.addPage([slots[i].pageW, slots[i].pageH]);
      sheet!.drawImage(await doc.embedJpg(pages[i].jpeg), { x: slots[i].x, y: slots[i].y, width: slots[i].w, height: slots[i].h });
    }
    return doc.save();
  }
  for (const p of pages) {
    const img = await doc.embedJpg(p.jpeg);
    const g = layout(size, p.width, p.height);
    const page = doc.addPage([g.pageW, g.pageH]);
    page.drawImage(img, { x: g.x, y: g.y, width: g.w, height: g.h });
  }
  return doc.save();
}

/** Appends the pages of several PDFs into one, keeping text and vector content (nothing is rasterised). */
export async function combinePdfs(files: Uint8Array[]): Promise<Uint8Array> {
  if (files.length === 0) throw new Error('Nothing to combine');
  const out = await PDFDocument.create();
  for (const bytes of files) {
    const src = await PDFDocument.load(bytes); // throws for encrypted or unreadable files
    const copied = await out.copyPages(src, src.getPageIndices());
    copied.forEach((p) => out.addPage(p));
  }
  out.setProducer('PDF Scanner');
  return out.save();
}

/** A new PDF holding only the given 0-based pages of `bytes`, in that order. */
export async function extractPages(bytes: Uint8Array, indices: number[]): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes);
  const valid = indices.filter((i) => Number.isInteger(i) && i >= 0 && i < src.getPageCount());
  if (valid.length === 0) throw new Error('No valid pages selected');
  const out = await PDFDocument.create();
  (await out.copyPages(src, valid)).forEach((p) => out.addPage(p));
  return out.save();
}

export async function pageCount(bytes: Uint8Array): Promise<number> {
  return (await PDFDocument.load(bytes)).getPageCount();
}

/** Makes `raw` safe as a file name base. Never empty. */
export function safeFileName(raw: string, fallback = 'Scan'): string {
  const cleaned = raw.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '').replace(/\.pdf$/i, '').trim().slice(0, 100).trim();
  return cleaned || fallback;
}

export const defaultName = (d = new Date()): string => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `Scan ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`;
};
