import { h, openSheet, toast } from '../dom';

const KEY = 'pdf-scanner.signature';
const INK = '#0b1f6b';

/** The saved signature as a PNG data address, or null. It never leaves this device (it lives in this browser only). */
export function loadSignature(): string | null {
  try { const v = localStorage.getItem(KEY); return v && v.startsWith('data:image/png') ? v : null; } catch { return null; }
}
export function saveSignature(dataUrl: string | null): void {
  try { if (dataUrl) localStorage.setItem(KEY, dataUrl); else localStorage.removeItem(KEY); } catch { toast('Could not keep the signature on this device.'); }
}

/** Crops transparent margins off a drawing; null when nothing was drawn. */
export function trimmed(src: HTMLCanvasElement, pad = 6): HTMLCanvasElement | null {
  const g = src.getContext('2d')!;
  const { width: w, height: hgt } = src;
  const d = g.getImageData(0, 0, w, hgt).data;
  let x0 = w, y0 = hgt, x1 = -1, y1 = -1;
  for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(hgt - 1, y1 + pad);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext('2d')!.drawImage(src, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

/** A sheet with a pad to draw a signature on (finger or pen). `onSaved` gets the new PNG; "Delete saved" clears it. */
export function openSignaturePad(onSaved: (dataUrl: string | null) => void): void {
  openSheet((close) => {
    const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
    const pad = h('canvas', { class: 'sigpad', 'aria-label': 'Draw your signature here', role: 'img' }) as HTMLCanvasElement;
    const W = 320, H = 160;
    pad.width = W * dpr; pad.height = H * dpr; pad.style.width = '100%'; pad.style.aspectRatio = `${W} / ${H}`;
    const g = pad.getContext('2d')!;
    g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = INK; g.lineWidth = 3.2 * dpr;
    let last: { x: number; y: number; mx: number; my: number } | null = null;
    const at = (e: PointerEvent) => { const r = pad.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * pad.width, y: ((e.clientY - r.top) / r.height) * pad.height }; };
    const hint = h('div', { class: 'sig-hint' }, 'Sign here');
    pad.addEventListener('pointerdown', (e) => {
      pad.setPointerCapture(e.pointerId); const p = at(e); last = { ...p, mx: p.x, my: p.y }; hint.hidden = true;
      g.beginPath(); g.arc(p.x, p.y, g.lineWidth / 2, 0, Math.PI * 2); g.fillStyle = INK; g.fill();
    });
    pad.addEventListener('pointermove', (e) => {
      if (!last) return;
      const p = at(e), mx = (last.x + p.x) / 2, my = (last.y + p.y) / 2;
      g.beginPath(); g.moveTo(last.mx, last.my); g.quadraticCurveTo(last.x, last.y, mx, my); g.stroke();
      last = { x: p.x, y: p.y, mx, my };
    });
    const end = () => { last = null; };
    pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
    const clear = () => { g.clearRect(0, 0, pad.width, pad.height); hint.hidden = false; };
    const done = h('button', { class: 'btn primary', type: 'button', onclick: () => {
      const t = trimmed(pad);
      if (!t) { toast('Draw your signature first.'); return; }
      onSaved(t.toDataURL('image/png')); close();
    } }, 'Use signature');
    const had = loadSignature();
    return [
      h('h2', {}, 'Your signature', h('small', {}, 'Draw it with your finger. It stays on this device.')),
      h('div', { class: 'sigwrap' }, pad, hint),
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: clear }, 'Clear'), done),
      had ? h('div', { class: 'stack' }, h('button', { class: 'btn', type: 'button', style: 'border-color:transparent;background:transparent;color:var(--danger)', onclick: () => { onSaved(null); close(); } }, 'Delete saved signature')) : h('span', {}),
    ];
  }, 'Draw signature');
}
