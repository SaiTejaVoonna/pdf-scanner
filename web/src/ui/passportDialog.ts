import { KB, formatExact } from '../core/bytes';
import { cropRect, mmToPx, sheetPositions, SHEETS, type SheetKind } from '../core/passport';
import { searchQuality } from '../core/sizing';
import { fileCard, toolPage } from './toolPage';
import { capPicker, dimPicker, PHOTO_PRESETS } from './dims';
import { chips, download, formatBytes, h, openDialog, toast } from '../dom';
import { icon } from './icons';
import { orient, turned, type Turn } from './photoOps';
import { canvasToBlob, decode } from '../imaging';

type Output = 'one' | SheetKind;

/** Cuts a passport or ID photo to the exact size a form wants (a preset, or your own width and height): drag and zoom to frame the face, then save one photo or a print sheet. */
export function openPassport(): void {
  let bmp: ImageBitmap | null = null;
  let src: CanvasImageSource & { width: number; height: number } | null = null; // the photo as turned
  let turn: Turn = 0;
  let output: Output = 'one';
  let zoom = 1, cx = 0.5, cy = 0.42;
  let previewUrl: string | null = null;
  openDialog((close) => {
    const picker = h('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
    const info = h('small', {}, 'Choose a photo of the face');
    const view = h('canvas', { class: 'pp-view', role: 'img', 'aria-label': 'Photo frame. Drag to move the photo.' }) as HTMLCanvasElement;
    const zoomIn = h('input', { type: 'range', min: '1', max: '4', step: '0.01', value: '1', 'aria-label': 'Zoom' }) as HTMLInputElement;
    const zoomField = h('label', { class: 'field', hidden: true }, 'Zoom', zoomIn);
    const cap = capPicker('Largest file');
    const status = h('div', { class: 'hint', role: 'status' });
    const resultImg = h('img', { class: 'pp-result', alt: 'The saved photo', hidden: true }) as HTMLImageElement;
    const go = h('button', { class: 'btn primary', disabled: true }, 'Make photo');
    const dims = dimPicker(PHOTO_PRESETS[0], () => { draw(); syncOutputs(); });
    const px = (): [number, number] => dims.size() ?? [413, 531];
    const aspect = () => px()[0] / px()[1];

    const draw = () => {
      const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
      const cw = Math.round(240 * dpr), ch = Math.max(1, Math.round(cw / aspect()));
      view.width = cw; view.height = ch; view.style.width = '240px'; view.style.aspectRatio = `${px()[0]} / ${px()[1]}`;
      const g = view.getContext('2d')!;
      g.fillStyle = '#ddd'; g.fillRect(0, 0, cw, ch);
      if (!bmp || !src) return;
      const r = cropRect(src.width, src.height, aspect(), zoom, cx, cy);
      g.drawImage(src, r.sx, r.sy, r.sw, r.sh, 0, 0, cw, ch);
      // A guide for the head (not saved): about 70 to 80% of the height, centred.
      g.strokeStyle = 'rgba(255,255,255,.9)'; g.setLineDash([6 * dpr, 5 * dpr]); g.lineWidth = 1.5 * dpr;
      g.beginPath(); g.ellipse(cw / 2, ch * 0.45, cw * 0.27, ch * 0.34, 0, 0, Math.PI * 2); g.stroke();
    };
    let drag: { x: number; y: number } | null = null;
    view.addEventListener('pointerdown', (e) => { if (!bmp) return; view.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY }; });
    view.addEventListener('pointermove', (e) => {
      if (!drag || !bmp || !src) return;
      const r = cropRect(src.width, src.height, aspect(), zoom, cx, cy), box = view.getBoundingClientRect();
      cx -= ((e.clientX - drag.x) * (r.sw / box.width)) / src.width; cy -= ((e.clientY - drag.y) * (r.sh / box.height)) / src.height;
      cx = Math.min(1, Math.max(0, cx)); cy = Math.min(1, Math.max(0, cy)); drag = { x: e.clientX, y: e.clientY }; draw();
    });
    const stop = () => { drag = null; };
    view.addEventListener('pointerup', stop); view.addEventListener('pointercancel', stop);
    zoomIn.addEventListener('input', () => { zoom = Number(zoomIn.value); draw(); });

    picker.addEventListener('change', async () => {
      const f = picker.files?.[0]; picker.value = '';
      if (!f) return;
      try { bmp?.close(); bmp = await decode(f); } catch { toast(`${f.name}: not a readable photo.`); return; }
      src = bmp; turn = 0; info.textContent = `${f.name} · ${bmp.width}×${bmp.height}`; rotRow.hidden = false; zoom = 1; cx = 0.5; cy = 0.42; zoomIn.value = '1'; zoomField.hidden = false; go.disabled = false; status.textContent = ''; draw();
    });

    const rotate = (by: 90 | -90) => { if (!bmp) return; turn = turned(turn, by); src = turn ? orient(bmp, turn, false) : bmp; cx = 0.5; cy = 0.42; draw(); };
    const rbtn = (label: string, run: () => void, flip = false) => h('button', { type: 'button', class: `rs-tool${flip ? ' flip' : ''}`, 'aria-label': label, onclick: run }, icon('rotate', 22), h('span', {}, label));
    const rotRow = h('div', { class: 'rs-tools', hidden: true }, rbtn('Rotate left', () => rotate(-90), true), rbtn('Rotate right', () => rotate(90)));
    const photo = (): HTMLCanvasElement => {
      const [w, hh] = px(), c = document.createElement('canvas'); c.width = w; c.height = hh;
      const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh); g.imageSmoothingQuality = 'high';
      const r = cropRect(src!.width, src!.height, aspect(), zoom, cx, cy);
      g.drawImage(src!, r.sx, r.sy, r.sw, r.sh, 0, 0, w, hh);
      return c;
    };
    go.addEventListener('click', async () => {
      if (!bmp) return;
      if (!dims.size()) { toast('Enter a width and height (at least 16 px).'); return; }
      go.disabled = true; status.textContent = 'Working…';
      try {
        const one = photo(), [pw, ph] = px(), tag = `${pw}x${ph}`;
        let blob: Blob, name: string, extra = '';
        const mm = dims.mm();
        if (output === 'one' || !mm) {
          const limit = cap.kb() === null ? null : Math.floor(cap.kb()! * KB);
          if (limit === null) blob = await canvasToBlob(one, 'image/jpeg', 0.92);
          else {
            const hit = await searchQuality(async (q) => (await canvasToBlob(one, 'image/jpeg', q)).size, limit, 0.1, 0.95, 7);
            blob = await canvasToBlob(one, 'image/jpeg', hit?.quality ?? 0.1);
            extra = hit ? ` · under ${cap.kb()} KB` : ' · could not get under the limit';
          }
          name = `photo-${tag}.jpg`; extra = ` · ${pw}×${ph} px${extra}`;
        } else {
          const sh = SHEETS[output], pos = sheetPositions(output, mm[0], mm[1]);
          if (!pos.length) { status.textContent = 'This photo does not fit on that sheet.'; return; }
          const c = document.createElement('canvas'); c.width = mmToPx(sh.w); c.height = mmToPx(sh.h);
          const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
          const cw = mmToPx(mm[0]), chh = mmToPx(mm[1]);
          for (const p of pos) { g.drawImage(one, mmToPx(p.x), mmToPx(p.y), cw, chh); g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 1; g.strokeRect(mmToPx(p.x) + 0.5, mmToPx(p.y) + 0.5, cw - 1, chh - 1); }
          blob = await canvasToBlob(c, 'image/jpeg', 0.93); name = `photos-${tag}-${output === 'a4' ? 'A4' : '4x6'}.jpg`; extra = ` · ${pos.length} photos on a ${sh.label}`;
        }
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = URL.createObjectURL(blob); resultImg.src = previewUrl; resultImg.hidden = false;
        download(blob, name, 'image/jpeg');
        status.textContent = `Saved ${name} · ${formatBytes(blob.size)} (${formatExact(blob.size)})${extra}`;
        resultImg.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } catch { status.textContent = 'Could not make the photo.'; }
      finally { go.disabled = false; }
    });

    const presetChips = chips(PHOTO_PRESETS.map((p) => ({ id: p.id as string, label: p.label })), PHOTO_PRESETS[0].id, (id) => {
      const p = PHOTO_PRESETS.find((x) => x.id === id)!; dims.apply(p); cap.set(p.max);
    });
    const outChips = chips<Output>([{ id: 'one', label: 'One photo' }, { id: 'p4x6', label: '4×6 inch sheet' }, { id: 'a4', label: 'A4 sheet' }], output, (id) => { output = id; });
    const outField = h('div', { class: 'field' }, h('span', {}, 'Save as'), outChips);
    // A size in pixels only has no size on paper, so print sheets are offered only for mm, cm and inch sizes.
    const syncOutputs = () => { const sheets = dims.mm() !== null; outField.hidden = !sheets; if (!sheets) { output = 'one'; outChips.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-checked', String(i === 0))); } };
    syncOutputs(); draw();
    return toolPage('Passport photo', close, picker,
      fileCard('image', 'Photo', info, () => picker.click(), 'Choose'),
      h('div', { class: 'pp-wrap' }, view), rotRow, h('p', { class: 'hint' }, 'Drag to put the face in the oval. The oval is not saved.'), zoomField,
      h('div', { class: 'field' }, h('span', {}, 'Pick the size your form asks for'), presetChips),
      h('div', { class: 'field' }, h('span', {}, 'Or type your own'), dims.el),
      cap.el, outField,
      status, h('div', { class: 'pp-wrap' }, resultImg),
      h('div', { class: 'row end' }, go));
  }, 'Passport photo').classList.add('full');
}
