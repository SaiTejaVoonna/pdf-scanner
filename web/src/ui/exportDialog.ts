import { drawMarks, isPlain, NO_MARKS, type Marks, type NumberStyle, type NumberSide } from '../core/marks';
import { signBox, signedPages, type SignPlace, type SignScope, type SignSize } from '../core/sign';
import { loadSignature, openSignaturePad, saveSignature } from './signature';
import { limitBytes, limitLabel, formatExact, SIZE_LIMITS, type SizeUnit } from '../core/bytes';
import { compressToTarget } from '../core/compress';
import { GRIDS, gridSlots, idCardSlots, buildPdf, defaultName, pdfOverheadBytes, PAGE_SIZES, pickQualityForTarget, QUALITIES, safeFileName, type PageSizeName, type QualityName } from '../core/pdf';
import { chips, download, formatBytes, h, openSheet, toast } from '../dom';
import { canvasToBlob, reencodeJpeg, renderPage } from '../imaging';
import { currentDoc, recordExport, state } from '../store';
import { icon } from './icons';
import { thumbUrl } from './thumbs';

/** Draws `src` at `maxSide` (never enlarging) onto a fresh canvas. */
function scaled(src: HTMLCanvasElement, maxSide: number): HTMLCanvasElement {
  const longest = Math.max(src.width, src.height);
  if (longest <= maxSide) return src;
  const s = maxSide / longest;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(src.width * s)); c.height = Math.max(1, Math.round(src.height * s));
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** Renders every page, builds the PDF in the browser, then offers Download and (where supported) Share. */
export function openExport(): void {
  let name = currentDoc()?.name ?? defaultName();
  let size: PageSizeName = 'a4';
  let quality: QualityName = 'high';
  let busy = false;
  let limitId = 'none';
  let signature = loadSignature(); // PNG data address of the saved signature, or null
  let signScope: SignScope = 'none', signPlace: SignPlace = 'right', signSize: SignSize = 'medium';
  let signImg: HTMLImageElement | null = null;
  const marks: Marks = { ...NO_MARKS };
  let limit: number | null = null; // the size limit in bytes, when one is chosen
  let closed = false;
  let estimating = true; // stops as soon as the real export starts, so two full renders never run at once
  const estimates: Partial<Record<QualityName, number>> = {};

  openSheet((close) => {
    const input = h('input', { type: 'text', value: name, maxlength: '100', oninput: () => { name = input.value; } });
    const customValue = h('input', { type: 'number', min: '1', step: 'any', inputmode: 'decimal', placeholder: 'e.g. 150', 'aria-describedby': 'size-hint' });
    const customUnit = h('select', { 'aria-label': 'Unit' }, h('option', { value: 'KB' }, 'KB'), h('option', { value: 'MB' }, 'MB'));
    const customRow = h('div', { class: 'limit-custom', hidden: true }, h('label', { class: 'field' }, 'Largest size', customValue), customUnit);
    const progress = h('progress', { max: '1', value: '0', hidden: true, 'aria-label': 'Export progress' });
    const status = h('div', { class: 'hint', role: 'status' });
    const sizeHint = h('div', { class: 'hint', id: 'size-hint', role: 'status' }, 'Calculating…');
    const dl = h('button', { class: 'btn primary' }, 'Create PDF');
    const share = h('button', { class: 'btn' }, icon('share', 20), 'Create and share');
    const cancel = h('button', { class: 'btn', style: 'border-color:transparent;background:transparent', onclick: close }, 'Keep scanning');
    const saved = h('div', { class: 'saved', hidden: true, role: 'status' });
    const form = h('div', { class: 'xform' });
    const canShare = typeof navigator.share === 'function' && typeof navigator.canShare === 'function';

    // Quality cards that show the estimated size once it is known.
    const QUALITY_NOTES: Record<QualityName, string> = { high: 'Sharpest', balanced: 'Good quality and size', small: 'Smaller file', tiny: 'Smallest file' };
    const qualityButtons = QUALITIES.map((q) => {
      const b = h('button', { type: 'button', class: 'qcard', role: 'radio', 'aria-checked': String(q.id === quality) }, h('strong', {}, q.label), h('span', { class: 'note' }, QUALITY_NOTES[q.id]), h('span', { class: 'size' }, 'Calculating…'));
      b.addEventListener('click', () => select(q.id));
      return b;
    });
    const select = (id: QualityName) => { quality = id; qualityButtons.forEach((b, i) => b.setAttribute('aria-checked', String(QUALITIES[i].id === id))); };
    const qualityRow = h('div', { class: 'qcards', role: 'radiogroup', 'aria-label': 'PDF quality' }, ...qualityButtons);
    const drawSizes = () => qualityButtons.forEach((b, i) => {
      const e = estimates[QUALITIES[i].id];
      b.querySelector('.size')!.textContent = e === undefined ? 'Calculating…' : `≈ ${formatBytes(e)}`;
    });
    const currentLimit = (): number | null => {
      if (limitId === 'none') return null;
      if (limitId === 'custom') return limitBytes(parseFloat(customValue.value), customUnit.value as SizeUnit);
      return SIZE_LIMITS.find((l) => l.id === limitId)?.bytes ?? null;
    };
    const ready = () => Object.keys(estimates).length === QUALITIES.length;
    const applyLimit = () => {
      limit = currentLimit();
      customRow.hidden = limitId !== 'custom';
      if (limit === null) { if (ready()) sizeHint.textContent = limitId === 'custom' ? 'Type the largest size the form allows.' : ''; return; }
      if (!ready()) { sizeHint.textContent = 'Still calculating…'; return; }
      const pick = pickQualityForTarget(estimates, limit);
      if (pick) { select(pick); sizeHint.textContent = `${QUALITIES.find((q) => q.id === pick)!.label} fits under ${limitLabel(limit)} (≈ ${formatBytes(estimates[pick]!)}).`; }
      else { select('tiny'); sizeHint.textContent = `Even Tiny is about ${formatBytes(estimates.tiny!)}. It will be squeezed further to fit under ${limitLabel(limit)} if it can.`; }
    };
    customValue.addEventListener('input', applyLimit);
    customUnit.addEventListener('change', applyLimit);
    const limitChips = chips([{ id: 'none', label: 'No limit' }, ...SIZE_LIMITS.map((l) => ({ id: l.id, label: limitLabel(l.bytes) })), { id: 'custom', label: 'Custom' }], limitId, (id) => { limitId = id; applyLimit(); if (id === 'custom') customValue.focus(); });

    // A live preview of the page that carries the marks (page number, watermark, stamp, signature), redrawn after every change.
    const previewCanvas = h('canvas', { class: 'xp-canvas', role: 'img', 'aria-label': 'Preview of a page with your marks' }) as HTMLCanvasElement;
    const previewBox = h('div', { class: 'xp', hidden: true }, previewCanvas, h('div', { class: 'hint' }, 'Preview'));
    let previewTimer = 0, previewSeq = 0;
    const paintSheet = async () => { // the first sheet of a "several per page" layout, with the pages where they will be printed
      const per = size === 'idcard' ? 2 : GRIDS[size as 'grid2'].cols * GRIDS[size as 'grid2'].rows, seq = ++previewSeq;
      const shown = await Promise.all(state.pages.slice(0, per).map((p) => renderPage(p, 360)));
      if (closed || seq !== previewSeq) { shown.forEach((c) => { c.width = c.height = 0; }); return; }
      const dims = shown.map((c) => ({ width: c.width, height: c.height }));
      const slots = size === 'idcard' ? idCardSlots(dims) : gridSlots(dims, GRIDS[size as 'grid2'].cols, GRIDS[size as 'grid2'].rows);
      const k = 520 / slots[0].pageW;
      previewCanvas.width = Math.round(slots[0].pageW * k); previewCanvas.height = Math.round(slots[0].pageH * k);
      const g = previewCanvas.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, previewCanvas.width, previewCanvas.height);
      shown.forEach((c, i) => { const t = slots[i]; g.drawImage(c, t.x * k, (t.pageH - t.y - t.h) * k, t.w * k, t.h * k); c.width = c.height = 0; });
      (previewBox.lastElementChild as HTMLElement).textContent = `Preview · first sheet (${state.pages.length} page${state.pages.length === 1 ? '' : 's'} on ${Math.ceil(state.pages.length / per)} sheet${Math.ceil(state.pages.length / per) === 1 ? '' : 's'})`;
    };
    const paintPreview = async () => {
      const n = state.pages.length, sheet = size === 'idcard' || size === 'grid2' || size === 'grid4' || size === 'grid6', active = sheet || (signature && signScope !== 'none') || !isPlain(marks);
      previewBox.hidden = !active || n === 0;
      if (previewBox.hidden) return;
      if (sheet) { try { await paintSheet(); } catch { previewBox.hidden = true; } return; }
      const carrier = signature && signScope !== 'none' ? signedPages(signScope, n) : marks.stamp.trim() ? signedPages(marks.stampScope, n) : null;
      const idx = carrier && carrier.size ? [...carrier][0] : 0, seq = ++previewSeq;
      try {
        const c = await renderPage(state.pages[idx], 560);
        if (closed || seq !== previewSeq) { c.width = c.height = 0; return; }
        if (!isPlain(marks)) drawMarks(c, idx, n, { ...marks, place: signPlace, size: signSize });
        if (signature && signImg?.complete && signImg.naturalWidth && signedPages(signScope, n).has(idx)) { const b = signBox(signPlace, signSize, c.width, c.height, signImg.naturalWidth / signImg.naturalHeight); c.getContext('2d')!.drawImage(signImg, b.x, b.y, b.w, b.h); }
        previewCanvas.width = c.width; previewCanvas.height = c.height;
        previewCanvas.getContext('2d')!.drawImage(c, 0, 0); c.width = c.height = 0;
        (previewBox.lastElementChild as HTMLElement).textContent = `Preview · page ${idx + 1} of ${n}`;
      } catch { previewBox.hidden = true; }
    };
    const schedulePreview = () => { clearTimeout(previewTimer); previewTimer = window.setTimeout(() => void paintPreview(), 120); };
    form.addEventListener('click', schedulePreview); form.addEventListener('input', schedulePreview); form.addEventListener('change', schedulePreview);
    // The pictures a pad draws are decoded asynchronously: redraw once the signature is ready.
    const afterSignature = () => { if (signImg) signImg.addEventListener('load', schedulePreview, { once: true }); schedulePreview(); };

    // Signature: draw it once, then put it on the last page, the first, or every page.
    const sigPreview = h('img', { class: 'sig-preview', alt: 'Your saved signature', hidden: true }) as HTMLImageElement;
    const sigOptions = h('div', { class: 'stack', hidden: true });
    const sigDraw = h('button', { class: 'btn', type: 'button' }, 'Draw signature');
    const showSignature = () => {
      sigPreview.hidden = !signature; if (signature) sigPreview.src = signature;
      sigDraw.textContent = signature ? 'Draw again' : 'Draw signature';
      sigOptions.hidden = !signature; updatePlace();
      if (signature) { signImg = new Image(); signImg.src = signature; afterSignature(); } else { signImg = null; signScope = 'none'; schedulePreview(); }
    };
    sigDraw.addEventListener('click', () => openSignaturePad((png) => { saveSignature(png); signature = png; if (png && signScope === 'none') { signScope = 'last'; scopeChips.replaceWith((scopeChips = makeScope())); } showSignature(); if (png) sigOptions.scrollIntoView({ block: 'nearest' }); }));
    const makeScope = () => chips<SignScope>([{ id: 'none', label: 'None' }, { id: 'last', label: 'Last page' }, { id: 'first', label: 'First page' }, { id: 'all', label: 'Every page' }], signScope, (id) => { signScope = id; });
    let scopeChips = makeScope();
    const placeBox = h('div', { class: 'stack', hidden: true },
      h('div', { class: 'hint' }, 'Place'), chips<SignPlace>([{ id: 'right', label: 'Bottom right' }, { id: 'center', label: 'Bottom centre' }, { id: 'left', label: 'Bottom left' }], signPlace, (id) => { signPlace = id; }),
      h('div', { class: 'hint' }, 'Size'), chips<SignSize>([{ id: 'small', label: 'Small' }, { id: 'medium', label: 'Medium' }, { id: 'large', label: 'Large' }], signSize, (id) => { signSize = id; }));
    const updatePlace = () => { placeBox.hidden = !(signature || marks.stamp.trim()); };
    sigOptions.append(scopeChips);
    // Text on the pages: numbers, a watermark across the page, and a stamp such as "Self attested" above the signature.
    const textInput = (label: string, hint: string, max: number, on: (v: string) => void) => {
      const el = h('input', { type: 'text', maxlength: String(max), placeholder: hint, 'aria-label': label, oninput: () => on(el.value) }) as HTMLInputElement;
      return h('label', { class: 'field' }, label, el);
    };
    const numberSideRow = h('div', { hidden: true }, chips<NumberSide>([{ id: 'center', label: 'Number in the centre' }, { id: 'right', label: 'Number on the right' }], marks.numberSide, (id) => { marks.numberSide = id; }));
    const stampScopeChips = chips<SignScope>([{ id: 'last', label: 'Last page' }, { id: 'first', label: 'First page' }, { id: 'all', label: 'Every page' }], marks.stampScope, (id) => { marks.stampScope = id; });
    const stampScopeRow = h('div', { hidden: true }, stampScopeChips);
    const textTools = h('div', { class: 'stack' },
      h('div', {}, h('div', { class: 'hint' }, 'Page numbers'),
        chips<NumberStyle>([{ id: 'none', label: 'None' }, { id: 'plain', label: '1, 2, 3' }, { id: 'of', label: 'Page 1 of 3' }], marks.numbers, (id) => { marks.numbers = id; numberSideRow.hidden = id === 'none'; })),
      numberSideRow,
      textInput('Watermark', 'For example: For admission only', 40, (v) => { marks.watermark = v; }),
      textInput('Stamp text', 'For example: Self attested', 60, (v) => { marks.stamp = v; stampScopeRow.hidden = !v.trim(); updatePlace(); }),
      stampScopeRow);
    showSignature();

    const strip = h('ul', { class: 'thumbstrip', 'aria-label': 'Pages in the PDF' });
    state.pages.forEach((p, i) => {
      const img = h('img', { alt: `Page ${i + 1}`, draggable: 'false' });
      thumbUrl(p).then((u) => { img.src = u; }).catch(() => undefined);
      strip.append(h('li', {}, img, h('span', {}, String(i + 1))));
    });

    // Work out the size of every quality in the background from a few sample pages (rendering every page twice is too heavy for a phone).
    void (async () => {
      const total: Record<string, number> = {};
      const top = QUALITIES[0].maxSide;
      const count = state.pages.length;
      const sample = count <= 3 ? state.pages.slice() : [state.pages[0], state.pages[Math.floor(count / 2)], state.pages[count - 1]];
      try {
        for (let i = 0; i < sample.length && !closed && estimating; i++) {
          const full = await renderPage(sample[i], top);
          for (const q of QUALITIES) {
            if (closed || !estimating) break;
            const c = scaled(full, q.maxSide);
            total[q.id] = (total[q.id] ?? 0) + (await canvasToBlob(c, 'image/jpeg', q.jpeg)).size;
            if (c !== full) c.width = c.height = 0;
          }
          full.width = full.height = 0;
          sizeHint.textContent = `Calculating… ${i + 1}/${sample.length}`;
        }
        if (closed || !estimating) return;
        const scale = count / Math.max(1, sample.length);
        for (const q of QUALITIES) estimates[q.id] = (total[q.id] ?? 0) * scale + pdfOverheadBytes(count);
        drawSizes();
        sizeHint.textContent = '';
        applyLimit();
      } catch { if (!closed) sizeHint.textContent = 'Could not estimate sizes.'; }
    })();

    async function build(): Promise<{ bytes: Uint8Array; file: string; reached: boolean }> {
      const q = QUALITIES.find((x) => x.id === quality)!;
      const jpegs = [];
      const signed = signedPages(signature && signImg ? signScope : 'none', state.pages.length);
      for (let i = 0; i < state.pages.length; i++) {
        status.textContent = `Rendering page ${i + 1} of ${state.pages.length}…`;
        progress.value = i / state.pages.length;
        const canvas = await renderPage(state.pages[i], q.maxSide);
        if (!isPlain(marks)) drawMarks(canvas, i, state.pages.length, { ...marks, place: signPlace, size: signSize });
        if (signImg && signed.has(i)) { const b = signBox(signPlace, signSize, canvas.width, canvas.height, signImg.naturalWidth / signImg.naturalHeight); canvas.getContext('2d')!.drawImage(signImg, b.x, b.y, b.w, b.h); }
        const blob = await canvasToBlob(canvas, 'image/jpeg', q.jpeg);
        jpegs.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height });
        canvas.width = canvas.height = 0; // release memory
      }
      const file = safeFileName(name);
      let bytes = await buildPdf(jpegs, size, file);
      let reached = true;
      if (limit !== null && bytes.length > limit) { // the limit always wins: shrink the photos step by step until it fits
        progress.removeAttribute('value');
        const r = await compressToTarget(bytes, limit, reencodeJpeg, (i, n) => { status.textContent = `Fitting under ${limitLabel(limit!)}… ${i + 1}/${n}`; });
        bytes = r.bytes; reached = r.reached;
      }
      return { bytes, file: `${file}.pdf`, reached };
    }
    async function run(action: 'download' | 'share') {
      if (busy || state.pages.length === 0) return;
      busy = true; estimating = false; progress.hidden = false; [dl, share, input, customValue].forEach((e) => ((e as HTMLButtonElement).disabled = true));
      try {
        const { bytes, file, reached } = await build();
        status.textContent = '';
        const verdict = limit === null ? '' : reached ? ` · under the ${limitLabel(limit)} limit` : ` · over the ${limitLabel(limit)} limit: this is the smallest it can be, try fewer pages or a larger limit`;
        form.hidden = true; saved.hidden = false;
        saved.replaceChildren(h('div', { class: 'bigcheck' }, icon('check', 40)), h('strong', {}, 'PDF saved'), h('span', { class: 'sv-file' }, file),
          h('span', { class: 'sv-size' }, `${state.pages.length} page${state.pages.length === 1 ? '' : 's'} · ${formatBytes(bytes.length)}`),
          h('small', { class: reached ? '' : 'warn' }, `${formatExact(bytes.length)}${verdict}`));
        dl.textContent = 'Download again'; share.replaceChildren(icon('share', 20), 'Share');
        recordExport(file.replace(/\.pdf$/i, ''), bytes, state.pages.length); // kept with the document, so it can be downloaded again
        if (action === 'share') {
          const f = new File([bytes as BlobPart], file, { type: 'application/pdf' });
          if (navigator.canShare({ files: [f] })) await navigator.share({ files: [f], title: file });
          else { download(bytes, file); toast('Sharing is not available here. Saved instead.'); }
        } else { download(bytes, file); }
      } catch (e) {
        if ((e as DOMException).name !== 'AbortError') { toast('Could not make the PDF.'); status.textContent = 'Export failed.'; }
      } finally { busy = false; progress.hidden = true; [dl, share, input, customValue].forEach((el) => ((el as HTMLButtonElement).disabled = false)); }
    }
    dl.addEventListener('click', () => void run('download'));
    share.addEventListener('click', () => void run('share'));
    if (!canShare) share.hidden = true;
    const n = state.pages.length;
    status.textContent = '';
    return [
      h('h2', {}, 'Make PDF', h('small', {}, `${n} page${n === 1 ? '' : 's'}`)),
      h('div', { class: 'sheet-body' },
        saved,
        (form.append(strip, previewBox,
          h('label', { class: 'field' }, 'File name', input),
          h('h3', { class: 'lab', style: 'padding:12px 0 6px;margin:0' }, 'Image quality'), qualityRow,
          h('h3', { class: 'lab', style: 'padding:14px 0 6px;margin:0' }, 'Size limit'), limitChips, customRow, sizeHint,
          h('details', { class: 'more' }, h('summary', {}, 'More options'),
            h('div', { class: 'stack' }, h('div', {}, h('div', { class: 'hint' }, 'Page size'), chips(PAGE_SIZES, size, (id) => { size = id; }), h('div', { class: 'hint' }, 'ID card sheet: two cards per A4 sheet, real size.')),
              h('div', {}, h('div', { class: 'hint' }, 'Text on pages'), textTools),
              h('div', {}, h('div', { class: 'hint' }, 'Signature'), h('div', { class: 'sig-row' }, sigPreview, sigDraw), sigOptions), placeBox))), form)),
      h('div', { class: 'sheet-foot' }, progress, status, h('div', { class: 'actions' }, share, dl), h('div', { class: 'stack', style: 'margin-top:4px' }, cancel)),
    ];
  }, 'Export PDF', () => { closed = true; });
}
