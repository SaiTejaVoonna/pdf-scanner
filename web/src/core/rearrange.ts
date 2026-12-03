import { degrees, PDFDocument } from 'pdf-lib';

/**
 * "3, 1, 2-4, 6-" into zero-based page indexes within `count` pages, in the order written. Unlike a "pages to keep" list, a page
 * may be named twice (it is then copied twice), a range may run backwards ("5-1"), and a page left out is dropped.
 * Returns an error message instead when the text cannot be read or names pages that do not exist.
 */
export function parseOrder(text: string, count: number): { pages: number[] } | { error: string } {
  const out: number[] = [];
  const parts = text.split(/[,;\s]+/).filter(Boolean);
  if (!parts.length) return { error: 'Type the new order, for example 3, 1, 2.' };
  for (const part of parts) {
    const m = /^(\d+)?(-)?(\d+)?$/.exec(part);
    if (!m || (!m[1] && !m[3])) return { error: `"${part}" is not a page or a range.` };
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

/**
 * A new PDF with the given pages (zero-based, repeats allowed) in the given order, each turned clockwise by `turn` on top of any
 * turn it already has. Pages are copied, not re-rendered, so text and quality are untouched.
 */
export async function rearrangePdf(input: Uint8Array, order: number[], turn: Turn = 0): Promise<Uint8Array> {
  if (order.length === 0) throw new Error('No pages chosen');
  const src = await PDFDocument.load(input, { updateMetadata: false });
  const out = await PDFDocument.create();
  for (const p of await out.copyPages(src, order)) {
    if (turn) p.setRotation(degrees((((p.getRotation().angle + turn) % 360) + 360) % 360));
    out.addPage(p);
  }
  return out.save();
}
