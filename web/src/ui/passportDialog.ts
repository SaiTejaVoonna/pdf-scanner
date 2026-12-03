import { KB, formatExact } from '../core/bytes';
import { cropRect, mmToPx, PHOTO_SIZES, sheetPositions, SHEETS, type SheetKind } from '../core/passport';
import { searchQuality } from '../core/sizing';
import { fileCard, toolPage } from './toolPage';
import { chips, download, formatBytes, h, openDialog, toast } from '../dom';
import { canvasToBlob, decode } from '../imaging';

type Output = 'one' | SheetKind;

/** Cuts a passport or ID photo to the exact size a form wants: pick the size, drag and zoom to frame the face, then save one photo or a print sheet. */
export function openPassport(): void {
  let bmp: ImageBitmap | null = null;
  let sizeId: string = PHOTO_SIZES[0].id, output: Output = 'one';
  let zoom = 1, cx = 0.5, cy = 0.42;
  openDialog((close) => {
    const picker = h('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
    const info = h('small', {}, 'Choose a photo of the face');
    const view = h('canvas', { class: 'pp-view', role: 'img', 'aria-label': 'Photo frame. Drag to move the photo.' }) as HTMLCanvasElement;
    const zoomIn = h('input', { type: 'range', min: '1', max: '4', step: '0.01', value: '1', 'aria-label': 'Zoom' }) as HTMLInputElement;
    const zoomField = h('label', { class: 'field', hidden: true }, 'Zoom', zoomIn);
    const maxKb = h('input', { type: 'number', min: '5', step: '1', placeholder: 'No limit', 'aria-label': 'Largest file in KB' }) as HTMLInputElement;
    const status = h('div', { class: 'hint', role: 'status' });
    const go = h('button', { class: 'btn primary', disabled: true }, 'Save');
    const size = () => PHOTO_SIZES.find((s) => s.id === sizeId)!;
    const aspect = () => size().w / size().h;

    const draw = () => {
      const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
      const cw = Math.round(240 * dpr), ch = Math.round(cw / aspect());
      view.width = cw; view.height = ch; view.style.width = '240px'; view.style.aspectRatio = `${size().w} / ${size().h}`;
      const g = view.getContext('2d')!;
      g.fillStyle = '#ddd'; g.fillRect(0, 0, cw, ch);
      if (!bmp) return;
      const r = cropRect(bmp.width, bmp.height, aspect(), zoom, cx, cy);
      g.drawImage(bmp, r.sx, r.sy, r.sw, r.sh, 0, 0, cw, ch);
      // A guide for the head (not saved): about 70 to 80% of the height, centred.
      g.strokeStyle = 'rgba(255,255,255,.9)'; g.setLineDash([6 * dpr, 5 * dpr]); g.lineWidth = 1.5 * dpr;
      g.beginPath(); g.ellipse(cw / 2, ch * 0.45, cw * 0.27, ch * 0.34, 0, 0, Math.PI * 2); g.stroke();
    };
    let drag: { x: number; y: number } | null = null;
    view.addEventListener('pointerdown', (e) => { if (!bmp) return; view.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY }; });
    view.addEventListener('pointermove', (e) => {
      if (!drag || !bmp) return;
      const r = cropRect(bmp.width, bmp.height, aspect(), zoom, cx, cy), box = view.getBoundingClientRect();
      cx -= ((e.clientX - drag.x) * (r.sw / box.width)) / bmp.width; cy -= ((e.clientY - drag.y) * (r.sh / box.height)) / bmp.height;
      cx = Math.min(1, Math.max(0, cx)); cy = Math.min(1, Math.max(0, cy)); drag = { x: e.clientX, y: e.clientY }; draw();
    });
    const stop = () => { drag = null; };
    view.addEventListener('pointerup', stop); view.addEventListener('pointercancel', stop);
    zoomIn.addEventListener('input', () => { zoom = Number(zoomIn.value); draw(); });

    picker.addEventListener('change', async () => {
      const f = picker.files?.[0]; picker.value = '';
      if (!f) return;
      try { bmp?.close(); bmp = await decode(f); } catch { toast(`${f.name}: not a readable photo.`); return; }
      info.textContent = `${f.name} · ${bmp.width}×${bmp.height}`; zoom = 1; cx = 0.5; cy = 0.42; zoomIn.value = '1'; zoomField.hidden = false; go.disabled = false; status.textContent = ''; draw();
    });

    const photo = (): HTMLCanvasElement => {
      const w = mmToPx(size().w), hh = mmToPx(size().h), c = document.createElement('canvas'); c.width = w; c.height = hh;
      const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh); g.imageSmoothingQuality = 'high';
      const r = cropRect(bmp!.width, bmp!.height, aspect(), zoom, cx, cy);
      g.drawImage(bmp!, r.sx, r.sy, r.sw, r.sh, 0, 0, w, hh);
      return c;
    };
    go.addEventListener('click', async () => {
      if (!bmp) return;
      go.disabled = true; status.textContent = 'Working…';
      try {
        const one = photo(), s = size(), tag = `${String(s.w).replace('.', '_')}x${String(s.h).replace('.', '_')}`;
        let blob: Blob, name: string, extra = '';
        if (output === 'one') {
          const limit = Number(maxKb.value) > 0 ? Math.floor(Number(maxKb.value) * KB) : null;
          if (limit === null) blob = await canvasToBlob(one, 'image/jpeg', 0.92);
          else {
            const hit = await searchQuality(async (q) => (await canvasToBlob(one, 'image/jpeg', q)).size, limit, 0.1, 0.95, 7);
            blob = await canvasToBlob(one, 'image/jpeg', hit?.quality ?? 0.1);
            extra = hit ? ` · under ${Number(maxKb.value)} KB` : ' · could not get under the limit';
          }
          name = `photo-${tag}.jpg`;
        } else {
          const sh = SHEETS[output], pos = sheetPositions(output, s.w, s.h);
          if (!pos.length) { status.textContent = 'This photo does not fit on that sheet.'; return; }
          const c = document.createElement('canvas'); c.width = mmToPx(sh.w); c.height = mmToPx(sh.h);
          const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
          for (const p of pos) { g.drawImage(one, mmToPx(p.x), mmToPx(p.y)); g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 1; g.strokeRect(mmToPx(p.x) + 0.5, mmToPx(p.y) + 0.5, one.width - 1, one.height - 1); }
          blob = await canvasToBlob(c, 'image/jpeg', 0.93); name = `photos-${tag}-${output === 'a4' ? 'A4' : '4x6'}.jpg`; extra = ` · ${pos.length} photos on a ${sh.label}`;
        }
        download(blob, name, 'image/jpeg');
        status.textContent = `${name} · ${formatBytes(blob.size)} (${formatExact(blob.size)})${extra}`;
      } catch { status.textContent = 'Could not make the photo.'; }
      finally { go.disabled = false; }
    });

    const sizeChips = chips(PHOTO_SIZES.map((s) => ({ id: s.id as string, label: s.label })), sizeId, (id) => { sizeId = id; draw(); });
    const outChips = chips<Output>([{ id: 'one', label: 'One photo' }, { id: 'p4x6', label: '4×6 inch sheet' }, { id: 'a4', label: 'A4 sheet' }], output, (id) => { output = id; maxField.hidden = id !== 'one'; });
    const maxField = h('label', { class: 'field' }, 'Largest file (KB)', maxKb);
    draw();
    return toolPage('Passport photo', close, picker,
      fileCard('image', 'Photo', info, () => picker.click(), 'Choose'),
      h('div', { class: 'pp-wrap' }, view), h('p', { class: 'hint' }, 'Drag to put the face in the oval. The oval is not saved.'), zoomField,
      h('div', { class: 'field' }, h('span', {}, 'Size (check your form)'), sizeChips),
      h('div', { class: 'field' }, h('span', {}, 'Save as'), outChips), maxField,
      status, h('div', { class: 'row end' }, go));
  }, 'Passport photo').classList.add('full');
}
