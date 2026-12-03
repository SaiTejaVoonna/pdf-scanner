export type SignScope = 'none' | 'first' | 'last' | 'all';
export type SignPlace = 'right' | 'center' | 'left';
export type SignSize = 'small' | 'medium' | 'large';

/** How wide the signature is, as a share of the page width. */
export const SIGN_WIDTH: Record<SignSize, number> = { small: 0.16, medium: 0.24, large: 0.34 };

/** Which pages (zero-based) of `count` get the signature. */
export function signedPages(scope: SignScope, count: number): Set<number> {
  if (scope === 'none' || count <= 0) return new Set();
  if (scope === 'first') return new Set([0]);
  if (scope === 'last') return new Set([count - 1]);
  return new Set(Array.from({ length: count }, (_, i) => i));
}

/**
 * Where the signature goes on a page of `pageW` x `pageH` pixels: near the bottom, at the chosen side, never closer than 6% to an
 * edge. `aspect` is the signature's width divided by its height. Never taller than a fifth of the page.
 */
export function signBox(place: SignPlace, size: SignSize, pageW: number, pageH: number, aspect: number): { x: number; y: number; w: number; h: number } {
  let w = pageW * SIGN_WIDTH[size];
  let h = w / Math.max(0.05, aspect);
  if (h > pageH * 0.2) { h = pageH * 0.2; w = h * aspect; }
  const margin = pageW * 0.06;
  const x = place === 'left' ? margin : place === 'right' ? pageW - margin - w : (pageW - w) / 2;
  return { x, y: pageH - pageH * 0.06 - h, w, h };
}
