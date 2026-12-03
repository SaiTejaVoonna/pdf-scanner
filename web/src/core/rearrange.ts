import { degrees, PDFDocument } from 'pdf-lib';

/** In a page order, this stands for an empty page. */
export const BLANK = -1;

/**
 * "3, 1, 2-4, 6-" into zero-based page indexes within `count` pages, in the order written. Unlike a "pages to keep" list, a page
 * may be named twice (it is then copied twice), a range may run backwards ("5-1"), and a page left out is dropped.
 * The word "blank" (or "b") adds an empty page. Returns an error message instead when the text cannot be read or names pages that do not exist.
 */
export function parseOrder(text: string, count: number): { pages: number[] } | { error: string } {
  const out: number[] = [];
  const parts = text.split(/[,;\s]+/).filter(Boolean);
  if (!parts.length) return { error: 'Type the new order, for example 3, 1, 2.' };
  for (const part of parts) {
    if (/^(blank|b)$/i.test(part)) { out.push(BLANK); continue; }
    const m = /^(\d+)?(-)?(\d+)?$/.exec(part);
    if (!m || (!m[1] && !m[3])) return { error: `"${part}" is not a page, a range or blank.` };
    const a = m[1] ? Number(m[1]) : 1, b = m[2] ? (m[3] ? Number(m[3]) : count) : a;
    if (a < 1 || b < 1 || a > count || b > count) return { error: `This PDF has ${count} page${count === 1 ? '' : 's'}; "${part}" is outside it.` };
    const step = a <= b ? 1 : -1;
    for (let p = a; step > 0 ? p <= b : p >= b; p += step) out.push(p - 1);
  }
  return { pages: out };
}

/** Ready-made orders for the common cases, as text for `parseOrder`. */
export const ORDER_PRESETS = {
  reverse: (count: number): string => (count > 1 ? `${count}-1` : '1'),
  odd: (count: number): string => Array.from({ length: Math.ceil(count / 2) }, (_, i) => i * 2 + 1).join(', '),
  even: (count: number): string => Array.from({ length: Math.floor(count / 2) }, (_, i) => i * 2 + 2).join(', '),
};

export type Turn = 0 | 90 | 180 | 270;

export interface PlanItem { /** Zero-based page of the original, or `BLANK`. */ src: number; /** Clockwise turn added to the page. */ turn: Turn }

/**
 * A new PDF made from `plan`: each item is a page of `input` (repeats allowed) or an empty page, turned clockwise by its own `turn`
 * on top of any turn it already has, with `trimMm` cut off every edge. Pages are copied, not re-rendered, so text and quality are
 * untouched. An empty page is as big as the page before it (A4 at the start).
 */
export async function applyPlan(input: Uint8Array, plan: PlanItem[], trimMm = 0): Promise<Uint8Array> {
  if (plan.length === 0 || plan.every((p) => p.src === BLANK)) throw new Error('No pages chosen');
  const src = await PDFDocument.load(input, { updateMetadata: false });
  const out = await PDFDocument.create();
  const real = await out.copyPages(src, plan.filter((p) => p.src !== BLANK).map((p) => p.src));
  let k = 0, size: [number, number] = [595.28, 841.89];
  const cut = (trimMm * 72) / 25.4;
  for (const item of plan) {
    if (item.src === BLANK) { out.addPage(size); continue; }
    const page = real[k++];
    if (item.turn) page.setRotation(degrees((((page.getRotation().angle + item.turn) % 360) + 360) % 360));
    if (cut > 0) {
      const b = page.getCropBox();
      if (b.width > cut * 4 && b.height > cut * 4) page.setCropBox(b.x + cut, b.y + cut, b.width - 2 * cut, b.height - 2 * cut);
    }
    out.addPage(page);
    size = [page.getWidth(), page.getHeight()];
  }
  return out.save();
}

/** The same turn for every page of `order` (zero-based pages, `BLANK` for an empty page). */
export const rearrangePdf = (input: Uint8Array, order: number[], turn: Turn = 0, trimMm = 0): Promise<Uint8Array> =>
  applyPlan(input, order.map((src) => ({ src, turn })), trimMm);
