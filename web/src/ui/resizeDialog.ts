import { safeFileName } from '../core/pdf';
import { fitBox, fitWithin, outputName, padJpeg, searchQuality } from '../core/sizing';
import { zipStore } from '../core/zip';
import { KB, formatExact } from '../core/bytes';
import { capPicker, dimPicker, FORM_PRESETS } from './dims';
import { chips, download, formatBytes, h, openDialog, toast } from '../dom';
import { canvasToBlob, decode } from '../imaging';
import { icon } from './icons';
import { fileCard, toolPage } from './toolPage';

interface Item { file: File; w: number; h: number }
interface Result { name: string; blob: Blob; w: number; h: number; before: number; note?: string }

const SIZES = [
  { id: 'orig', label: 'Original', side: null },
  { id: '2048', label: 'Large 2048', side: 2048 },
  { id: '1280', label: 'Medium 1280', side: 1280 },
  { id: '800', label: 'Small 800', side: 800 },
  { id: 'custom', label: 'Custom', side: null },
] as const;
type SizeId = (typeof SIZES)[number]['id'];

/** Resizes photos for upload forms: a longest side, or an exact size (pixels or millimetres at a DPI), with a file-size range. */
export function openResize(): void {
  const items: Item[] = [];
  let results: Result[] = [];
  let mode: 'side' | 'exact' = 'exact';
  let sizeId: SizeId = '1280';
  let format: 'jpeg' | 'png' | 'webp' = 'jpeg';
  let turn: 0 | 90 | 180 | 270 = 0, flip = false;
  let fit: 'crop' | 'fit' = 'crop';

  openDialog((close) => {
    const list = h('ul', { class: 'list' });
    const status = h('div', { class: 'hint', role: 'status' }, '');
    const resultList = h('ul', { class: 'result-list', 'aria-label': 'Resized images' });
    const picker = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
    const custom = h('input', { type: 'number', min: '64', max: '10000', step: '1', value: '1000', id: 'rs-custom', 'aria-label': 'Longest side in pixels' });
    const customField = h('label', { class: 'field', hidden: true }, 'Longest side (pixels)', custom);
    const dims = dimPicker(FORM_PRESETS[0], () => undefined);
    const cap = capPicker('Largest file');
    const minKb = h('input', { type: 'number', min: '1', step: '1', placeholder: 'No minimum', id: 'rs-min' });
    const go = h('button', { class: 'btn primary', disabled: true }, 'Resize');
    const zipBtn = h('button', { class: 'btn', hidden: true }, 'Download all (ZIP)');

    const draw = () => {
      list.replaceChildren(...items.map((it, i) => h('li', {},
        h('span', {}, `${it.file.name} · ${it.w}×${it.h} · ${formatBytes(it.file.size)}`),
        h('button', { class: 'icon-btn', 'aria-label': `Remove ${it.file.name}`, onclick: () => { items.splice(i, 1); draw(); } }, icon('close', 20)))));
      go.disabled = items.length === 0;
    };
    picker.addEventListener('change', async () => {
      for (const file of Array.from(picker.files ?? [])) {
        try { const b = await decode(file); items.push({ file, w: b.width, h: b.height }); b.close(); }
        catch { toast(`Skipped ${file.name}: not an image.`); }
      }
      picker.value = ''; draw();
    });

    const sideLimit = (): number | null => {
      if (sizeId === 'custom') { const v = Math.round(Number(custom.value)); return Number.isFinite(v) && v >= 16 ? v : null; }
      return SIZES.find((s) => s.id === sizeId)!.side;
    };
    const kb = (el: HTMLInputElement): number | null => { const v = Number(el.value); return el.value && v > 0 ? Math.floor(v * KB) : null; };
    const exactSize = (): [number, number] | null => dims.size();

    async function resizeOne(it: Item, side: number | null, exact: [number, number] | null, max: number | null, min: number | null, taken: Set<string>): Promise<Result> {
      const bmp = await decode(it.file);
      try {
        const type = format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';
        // Turn and flip first, so everything after works on the picture the way the person wants it.
        const srcW = turn % 180 ? bmp.height : bmp.width, srcH = turn % 180 ? bmp.width : bmp.height;
        let source: CanvasImageSource = bmp;
        if (turn || flip) {
          const t = document.createElement('canvas'); t.width = srcW; t.height = srcH;
          const tg = t.getContext('2d')!; tg.translate(srcW / 2, srcH / 2); tg.rotate((turn * Math.PI) / 180); if (flip) tg.scale(-1, 1);
          tg.drawImage(bmp, -bmp.width / 2, -bmp.height / 2); source = t;
        }
        let [w, hh] = exact ?? fitWithin(srcW, srcH, side);
        const render = (cw: number, ch: number) => {
          const c = document.createElement('canvas'); c.width = cw; c.height = ch;
          const g = c.getContext('2d')!;
          g.fillStyle = '#fff'; g.fillRect(0, 0, cw, ch); // a white background (also under transparent PNGs)
          g.imageSmoothingQuality = 'high';
          if (exact) { const b = fitBox(srcW, srcH, cw, ch, fit); g.drawImage(source, b.sx, b.sy, b.sWidth, b.sHeight, b.dx, b.dy, b.dWidth, b.dHeight); }
          else g.drawImage(source, 0, 0, cw, ch);
          return c;
        };
        let canvas = render(w, hh);
        let blob: Blob, note: string | undefined;
        const startW = w;
        if (max === null) blob = await canvasToBlob(canvas, type, 0.85);
        else {
          // Lower the JPEG quality first. In "longest side" mode, if that is not enough the pixels shrink too; an exact size never changes.
          let found: Blob | null = null;
          for (let attempt = 0; attempt < 12 && !found; attempt++) {
            if (format !== 'png') {
              const hit = await searchQuality(async (q) => (await canvasToBlob(canvas, type, q)).size, max, exact ? 0.15 : 0.4);
              if (hit) found = await canvasToBlob(canvas, type, hit.quality);
            } else {
              const b = await canvasToBlob(canvas, type);
              if (b.size <= max) found = b;
            }
            if (!found) {
              if (exact || w <= 32 || hh <= 32) break;
              w = Math.max(16, Math.round(w * 0.8)); hh = Math.max(16, Math.round(hh * 0.8));
              canvas = render(w, hh);
            }
          }
          if (found) { blob = found; if (w !== startW) note = 'also made smaller to fit the limit'; }
          else { blob = await canvasToBlob(canvas, type, exact ? 0.15 : 0.4); note = 'could not reach the limit'; }
        }
        if (min !== null && blob.size < min) {
          if (blob.type === 'image/jpeg') { blob = new Blob([padJpeg(new Uint8Array(await blob.arrayBuffer()), min) as BlobPart], { type }); note = [note, 'padded to the minimum size'].filter(Boolean).join('; '); }
          else note = [note, 'only JPEG can be padded to a minimum size'].filter(Boolean).join('; ');
        }
        if (format === 'webp' && blob.type !== 'image/webp') note = [note, 'this browser cannot save WebP, so it is a PNG'].filter(Boolean).join('; ');
        const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
        return { name: outputName(it.file.name, ext, taken), blob, w, h: hh, before: it.file.size, note };
      } finally { bmp.close(); }
    }

    go.addEventListener('click', async () => {
      const side = mode === 'side' ? sideLimit() : null;
      const exact = mode === 'exact' ? exactSize() : null;
      if (mode === 'side' && sizeId === 'custom' && side === null) { toast('Enter at least 16 pixels.'); return; }
      if (mode === 'exact' && exact === null) { toast('Enter a width and height, and a DPI for millimetres.'); return; }
      const max = cap.kb() === null ? null : Math.floor(cap.kb()! * KB), min = kb(minKb);
      if (max !== null && min !== null && min > max) { toast('Smallest cannot be bigger than largest.'); return; }
      go.disabled = true; zipBtn.hidden = true; results = []; resultList.replaceChildren();
      const taken = new Set<string>();
      for (let i = 0; i < items.length; i++) {
        status.textContent = `Resizing ${i + 1} of ${items.length}…`;
        try { results.push(await resizeOne(items[i], side, exact, max, min, taken)); }
        catch { toast(`Could not resize ${items[i].file.name}.`); }
      }
      const missed = results.filter((r) => r.note?.includes('could not reach the limit')).length;
      status.textContent = results.length ? `Done: ${results.length} image${results.length > 1 ? 's' : ''} resized.${missed ? ` ${missed} could not reach the size limit.` : ''}` : 'Nothing was resized.';
      resultList.replaceChildren(...results.map((r) => {
        const url = URL.createObjectURL(r.blob);
        return h('li', {},
          h('img', { class: 'rs-thumb', src: url, alt: `Preview of ${r.name}`, onload: () => setTimeout(() => URL.revokeObjectURL(url), 60_000) }),
          h('span', { class: 'rs-info' }, h('span', { class: 'name' }, r.name), h('span', { class: 'sizes' }, `${r.w}×${r.h} px · ${formatBytes(r.blob.size)} (${formatExact(r.blob.size)}) · was ${formatBytes(r.before)}${r.note ? ` · ${r.note}` : ''}`)),
          h('button', { class: 'btn', 'aria-label': `Download ${r.name}`, onclick: () => download(r.blob, r.name, r.blob.type) }, 'Save'));
      }));
      if (results.length) resultList.scrollIntoView({ block: 'center', behavior: 'smooth' });
      zipBtn.hidden = results.length < 2;
      go.disabled = items.length === 0;
    });
    zipBtn.addEventListener('click', async () => {
      const files = await Promise.all(results.map(async (r) => ({ name: r.name, data: new Uint8Array(await r.blob.arrayBuffer()) })));
      download(zipStore(files), `${safeFileName('Resized images')}.zip`, 'application/zip');
    });

    const sideBox = h('div', { class: 'field-group', hidden: true }, h('div', { class: 'field' }, h('span', {}, 'Size (longest side)'), chips(SIZES.map((s) => ({ id: s.id, label: s.label })), sizeId, (id) => { sizeId = id; customField.hidden = id !== 'custom'; })), customField);
    const presetChips = chips(FORM_PRESETS.map((p) => ({ id: p.id, label: p.label })), FORM_PRESETS[0].id, (id) => {
      const p = FORM_PRESETS.find((x) => x.id === id)!;
      dims.apply(p); cap.set(p.max); minKb.value = p.min;
    });
    const fitChips = chips([{ id: 'crop' as const, label: 'Crop to fill' }, { id: 'fit' as const, label: 'Fit on white' }], fit, (id) => { fit = id; });
    const exactBox = h('div', { class: 'field-group' },
      h('div', { class: 'field' }, h('span', {}, 'Pick the size your form asks for'), presetChips),
      h('div', { class: 'field' }, h('span', {}, 'Or type your own'), dims.el),
      h('div', { class: 'field' }, h('span', {}, 'If the photo has a different shape'), fitChips));
    const modeChips = chips([{ id: 'exact' as const, label: 'Form size' }, { id: 'side' as const, label: 'Just make it smaller' }], mode, (id) => { mode = id; sideBox.hidden = id !== 'side'; exactBox.hidden = id !== 'exact'; });
    const formatChips = chips([{ id: 'jpeg' as const, label: 'JPG (smaller)' }, { id: 'png' as const, label: 'PNG' }, { id: 'webp' as const, label: 'WebP' }], format, (id) => { format = id; });
    const rotateChips = chips([{ id: 't0', label: 'None' }, { id: 't90', label: 'Right 90°' }, { id: 't270', label: 'Left 90°' }, { id: 't180', label: 'Upside down' }], 't0', (id) => { turn = ({ t0: 0, t90: 90, t180: 180, t270: 270 } as const)[id as 't0']; });
    const flipChips = chips([{ id: 'no', label: 'No' }, { id: 'yes', label: 'Mirror left-right' }], 'no', (id) => { flip = id === 'yes'; });
    sideBox.hidden = mode !== 'side'; exactBox.hidden = mode !== 'exact';
    return toolPage('Resize photo', close, picker,
      fileCard('image', 'Photos', 'Choose photos', () => picker.click(), 'Add'),
      list, modeChips, sideBox, exactBox,
      cap.el,
      h('div', { class: 'field' }, h('span', {}, 'Save as'), formatChips),
      h('details', { class: 'more' }, h('summary', {}, 'More: rotate, mirror, smallest file'),
        h('div', { class: 'field-group' }, h('div', { class: 'field' }, h('span', {}, 'Rotate the photo'), rotateChips), h('div', { class: 'field' }, h('span', {}, 'Mirror'), flipChips),
          h('label', { class: 'field' }, 'Smallest file (KB), for forms that need a minimum', minKb))),
      status, resultList,
      h('div', { class: 'row end' }, zipBtn, go));
  }, 'Resize photo').classList.add('full');
}
