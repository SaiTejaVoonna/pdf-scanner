import { signBox, signedPages, type SignPlace, type SignScope, type SignSize } from './sign';

export type NumberStyle = 'none' | 'plain' | 'of';
export type NumberSide = 'center' | 'right';

/** What is written on every page besides the scan itself. */
export interface Marks {
  numbers: NumberStyle; numberSide: NumberSide;
  watermark: string;
  stamp: string; stampScope: SignScope; place: SignPlace; size: SignSize;
}
export const NO_MARKS: Marks = { numbers: 'none', numberSide: 'center', watermark: '', stamp: '', stampScope: 'last', place: 'right', size: 'medium' };

/** "", "3" or "Page 3 of 7" for the page at zero-based `index`. */
export function pageNumberText(style: NumberStyle, index: number, total: number): string {
  if (style === 'none') return '';
  return style === 'plain' ? String(index + 1) : `Page ${index + 1} of ${total}`;
}

/** True when nothing would be drawn on any page. */
export const isPlain = (m: Marks): boolean => m.numbers === 'none' && !m.watermark.trim() && !m.stamp.trim();

const INK = '#0b1f6b';
const font = (px: number, weight = 600) => `${weight} ${Math.round(px)}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

/** Draws page number, watermark and stamp on a rendered page (a signature, if any, goes on afterwards). */
export function drawMarks(c: HTMLCanvasElement, index: number, total: number, m: Marks): void {
  const g = c.getContext('2d')!;
  const W = c.width, H = c.height;
  g.save();
  g.textBaseline = 'alphabetic';
  const mark = m.watermark.trim().slice(0, 40);
  if (mark) { // across the middle, tilted, light enough to read through
    g.save();
    g.translate(W / 2, H / 2); g.rotate(-Math.atan2(H, W) * 0.75);
    let px = W * 0.14; g.font = font(px, 700);
    const maxW = Math.hypot(W, H) * 0.7;
    const w = g.measureText(mark).width; if (w > maxW) { px *= maxW / w; g.font = font(px, 700); }
    g.fillStyle = 'rgba(110, 110, 120, 0.22)'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(mark, 0, 0); g.restore();
  }
  const num = pageNumberText(m.numbers, index, total);
  if (num) {
    const px = W * 0.026; g.font = font(px, 500); g.fillStyle = 'rgba(40, 40, 50, 0.85)';
    g.textAlign = m.numberSide === 'right' ? 'right' : 'center';
    g.fillText(num, m.numberSide === 'right' ? W - W * 0.06 : W / 2, H - H * 0.022);
  }
  const stamp = m.stamp.trim().slice(0, 60);
  if (stamp && signedPages(m.stampScope, total).has(index)) { // right above the place where a signature goes
    const slot = signBox(m.place, m.size, W, H, 3);
    const px = W * 0.03; g.font = font(px, 700); g.fillStyle = INK;
    g.textAlign = m.place === 'left' ? 'left' : m.place === 'right' ? 'right' : 'center';
    const x = m.place === 'left' ? slot.x : m.place === 'right' ? slot.x + slot.w : slot.x + slot.w / 2;
    let w = g.measureText(stamp).width; if (w > W * 0.8) { g.font = font((px * W * 0.8) / w, 700); w = W * 0.8; }
    g.fillText(stamp, Math.min(W - W * 0.04, Math.max(W * 0.04 + (m.place === 'right' ? w : 0), x)), slot.y - px * 0.4);
  }
  g.restore();
}
