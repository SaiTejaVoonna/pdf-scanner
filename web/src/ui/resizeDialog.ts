import { safeFileName } from '../core/pdf';
import { fitBox, fitWithin, outputName, padJpeg, searchQuality } from '../core/sizing';
import { zipStore } from '../core/zip';
import { KB, formatExact } from '../core/bytes';
import { capPicker, dimPicker, FORM_PRESETS } from './dims';
import { chips, download, formatBytes, h, openDialog, toast } from '../dom';
import { canvasToBlob, decode } from '../imaging';
import { icon } from './icons';
import { fileCard, toolPage } from './toolPage';
import { orient, turned, type Turn } from './photoOps';

interface Item { file: File; w: number; h: number; bmp: ImageBitmap; url: string; turn: Turn; flip: boolean }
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
  let sel = 0;
  let fit: 'crop' | 'fit' = 'crop';

  openDialog((close) => {
    const list = h('ul', { class: 'pgrid rs-grid', 'aria-label': 'Your photos' });
    const previewCanvas = h('canvas', { class: 'rs-canvas', role: 'img', 'aria-label': 'Preview of the resized photo' }) as HTMLCanvasElement;
    const previewLabel = h('div', { class: 'rs-label', role: 'status' });
    const status = h('div', { class: 'hint', role: 'status' }, '');
    const resultList = h('ul', { class: 'result-list', 'aria-label': 'Resized images' });
    const picker = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
    const custom = h('input', { type: 'number', min: '64', max: '10000', step: '1', value: '1000', id: 'rs-custom', 'aria-label': 'Longest side in pixels' });
    const customField = h('label', { class: 'field', hidden: true }, 'Longest side (pixels)', custom);
    const dims = dimPicker(FORM_PRESETS[0], () => paintPreview());
    const cap = capPicker('Largest file');
    const minKb = h('input', { type: 'number', min: '1', step: '1', placeholder: 'No minimum', id: 'rs-min' });
    const go = h('button', { class: 'btn primary', disabled: true }, 'Resize');
    const zipBtn = h('button', { class: 'btn', hidden: true }, 'Download all (ZIP)');

    const sideLimit = (): number | null => {
      if (sizeId === 'custom') { const v = Math.round(Number(custom.value)); return Number.isFinite(v) && v >= 16 ? v : null; }
      return SIZES.find((s) => s.id === sizeId)!.side;
    };
    /** Draws the selected photo the way it will be saved: turned, mirrored, and cut or fitted to the chosen size. */
    const paintPreview = () => {
      const it = items[sel];
      previewBox.hidden = !it;
      if (!it) return;
      const sideways = it.turn % 180 !== 0, ow = sideways ? it.h : it.w, oh = sideways ? it.w : it.h;
      const [tw, th] = mode === 'exact' ? (dims.size() ?? [ow, oh]) : fitWithin(ow, oh, sideLimit());
      const dpr = Math.min(2, globalThis.devicePixelRatio || 1), k = Math.min(300 / tw, 190 / th);
      const cw = Math.max(1, Math.round(tw * k)), ch = Math.max(1, Math.round(th * k));
      previewCanvas.width = Math.round(cw * dpr); previewCanvas.height = Math.round(ch * dpr);
      previewCanvas.style.width = `${cw}px`; previewCanvas.style.height = `${ch}px`;
      const g = previewCanvas.getContext('2d')!, o = orient(it.bmp, it.turn, it.flip, 900);
      g.fillStyle = '#fff'; g.fillRect(0, 0, previewCanvas.width, previewCanvas.height); g.imageSmoothingQuality = 'high';
      if (mode === 'exact') { const b = fitBox(o.width, o.height, previewCanvas.width, previewCanvas.height, fit); g.drawImage(o, b.sx, b.sy, b.sWidth, b.sHeight, b.dx, b.dy, b.dWidth, b.dHeight); }
      else g.drawImage(o, 0, 0, previewCanvas.width, previewCanvas.height);
      previewLabel.textContent = `${tw} × ${th} px${dims.size() === null && mode === 'exact' ? ' (check the size)' : ''}`;
    };
    const draw = () => {
      if (sel >= items.length) sel = Math.max(0, items.length - 1);
      list.replaceChildren(...items.map((it, i) => h('li', { class: 'pcard' },
        h('div', { class: 'pc-sheet', 'data-selected': String(i === sel) },
          h('button', { type: 'button', class: 'rs-pick', 'aria-label': `Preview ${it.file.name}`, 'aria-pressed': String(i === sel), onclick: () => { sel = i; draw(); } },
            h('img', { src: it.url, alt: '', draggable: 'false', style: `transform: rotate(${it.turn}deg) scaleX(${it.flip ? -1 : 1})` })),
          h('button', { class: 'pc-x', 'aria-label': `Remove ${it.file.name}`, onclick: () => { const [r] = items.splice(i, 1); r.bmp.close(); URL.revokeObjectURL(r.url); draw(); } }, icon('close', 16))),
        h('span', { class: 'rs-cap' }, h('b', {}, it.file.name), h('small', {}, `${it.w}×${it.h} · ${formatBytes(it.file.size)}`)))));
      go.disabled = items.length === 0;
      paintPreview();
    };
    picker.addEventListener('change', async () => {
      for (const file of Array.from(picker.files ?? [])) {
        try { const b = await decode(file); items.push({ file, w: b.width, h: b.height, bmp: b, url: URL.createObjectURL(file), turn: 0, flip: false }); sel = items.length - 1; }
        catch { toast(`Skipped ${file.name}: not an image.`); }
      }
      picker.value = ''; draw();
    });
    const rotate = (by: 90 | -90) => { const it = items[sel]; if (it) { it.turn = turned(it.turn, by); draw(); } };
    const mirror = () => { const it = items[sel]; if (it) { it.flip = !it.flip; draw(); } };
    const tool = (label: string, ic: Parameters<typeof icon>[0], run: () => void, flipIcon = false) =>
      h('button', { type: 'button', class: `rs-tool${flipIcon ? ' flip' : ''}`, 'aria-label': label, title: label, onclick: run }, icon(ic, 22), h('span', {}, label));
    const previewBox = h('div', { class: 'rs-preview', hidden: true },
      h('div', { class: 'rs-stage' }, previewCanvas), previewLabel,
      h('div', { class: 'rs-tools' }, tool('Rotate left', 'rotate', () => rotate(-90), true), tool('Rotate right', 'rotate', () => rotate(90)), tool('Mirror', 'flip', mirror)));

    const kb = (el: HTMLInputElement): number | null => { const v = Number(el.value); return el.value && v > 0 ? Math.floor(v * KB) : null; };
    const exactSize = (): [number, number] | null => dims.size();

    async function resizeOne(it: Item, side: number | null, exact: [number, number] | null, max: number | null, min: number | null, taken: Set<string>): Promise<Result> {
      const bmp = await decode(it.file);
      try {
        const type = format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';
        // Turn and flip first, so everything after works on the picture the way the person wants it.
        const srcW = it.turn % 180 ? bmp.height : bmp.width, srcH = it.turn % 180 ? bmp.width : bmp.height;
        const source: CanvasImageSource = it.turn || it.flip ? orient(bmp, it.turn, it.flip) : bmp;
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

    const sideBox = h('div', { class: 'field-group', hidden: true }, h('div', { class: 'field' }, h('span', {}, 'Size (longest side)'), chips(SIZES.map((s) => ({ id: s.id, label: s.label })), sizeId, (id) => { sizeId = id; customField.hidden = id !== 'custom'; paintPreview(); })), customField);
    const presetChips = chips(FORM_PRESETS.map((p) => ({ id: p.id, label: p.label })), FORM_PRESETS[0].id, (id) => {
      const p = FORM_PRESETS.find((x) => x.id === id)!;
      dims.apply(p); cap.set(p.max); minKb.value = p.min; paintPreview();
    });
    const fitChips = chips([{ id: 'crop' as const, label: 'Crop to fill' }, { id: 'fit' as const, label: 'Fit on white' }], fit, (id) => { fit = id; paintPreview(); });
    const exactBox = h('div', { class: 'field-group' },
      h('div', { class: 'field' }, h('span', {}, 'Pick the size your form asks for'), presetChips),
      h('div', { class: 'field' }, h('span', {}, 'Or type your own'), dims.el),
      h('div', { class: 'field' }, h('span', {}, 'If the photo has a different shape'), fitChips));
    const modeChips = chips([{ id: 'exact' as const, label: 'Form size' }, { id: 'side' as const, label: 'Just make it smaller' }], mode, (id) => { mode = id; sideBox.hidden = id !== 'side'; exactBox.hidden = id !== 'exact'; paintPreview(); });
    const formatChips = chips([{ id: 'jpeg' as const, label: 'JPG (smaller)' }, { id: 'png' as const, label: 'PNG' }, { id: 'webp' as const, label: 'WebP' }], format, (id) => { format = id; });
    sideBox.hidden = mode !== 'side'; exactBox.hidden = mode !== 'exact';
    return toolPage('Resize photo', close, picker,
      fileCard('image', 'Photos', 'Choose photos', () => picker.click(), 'Add'),
      list, previewBox, modeChips, sideBox, exactBox,
      cap.el,
      h('div', { class: 'field' }, h('span', {}, 'Save as'), formatChips),
      h('details', { class: 'more' }, h('summary', {}, 'More: smallest file'),
        h('div', { class: 'field-group' }, h('label', { class: 'field' }, 'Smallest file (KB), for forms that need a minimum', minKb))),
      status, resultList,
      h('div', { class: 'row end' }, zipBtn, go));
  }, 'Resize photo', () => { items.forEach((i) => { i.bmp.close(); URL.revokeObjectURL(i.url); }); }).classList.add('full');
}
