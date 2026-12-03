import { safeFileName } from '../core/pdf';
import type { PagePhoto } from '../core/pdfimages';
import { zipStore } from '../core/zip';
import { fileCard, toolPage } from './toolPage';
import { icon } from './icons';
import { download, formatBytes, h, openDialog, toast } from '../dom';
import { loadPdfView, pageThumb, type PdfView } from './pdfView';

/** Saves the photo of each page of a scanned PDF as a JPEG file, with no loss of quality. Tap the pages you want. */
export function openPdfPhotos(): void {
  let base = 'document', view: PdfView | null = null;
  const chosen = new Set<number>();
  openDialog((close) => {
    const picker = h('input', { type: 'file', accept: 'application/pdf,.pdf', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
    const info = h('small', {}, 'Choose a scanned PDF');
    const grid = h('ul', { class: 'pgrid', 'aria-label': 'Pages' });
    const status = h('div', { class: 'hint', role: 'status' });
    const go = h('button', { class: 'btn primary', hidden: true }, 'Save photos');
    const quick = h('div', { class: 'chips', hidden: true });
    const photos = (): PagePhoto[] => [...chosen].sort((a, b) => a - b).map((i) => view!.pages[i].info.photo!);
    const width = () => String(Math.max(...view!.pages.map((p) => p.info.index + 1))).length;
    const name = (p: PagePhoto) => `${base}-page-${String(p.page + 1).padStart(width(), '0')}.jpg`;
    const paint = () => {
      grid.querySelectorAll<HTMLElement>('.pc-sheet').forEach((el, i) => { el.dataset.selected = String(chosen.has(i)); el.setAttribute('aria-pressed', String(chosen.has(i))); });
      const n = chosen.size;
      go.hidden = !view; go.disabled = n === 0; go.textContent = n === 1 ? 'Save photo' : n > 1 ? `Save ${n} photos in a ZIP` : 'Save photos';
    };
    const all = () => { chosen.clear(); view!.pages.forEach((p, i) => { if (p.info.photo) chosen.add(i); }); paint(); };
    picker.addEventListener('change', async () => {
      const f = picker.files?.[0]; picker.value = '';
      if (!f) return;
      try {
        const v = await loadPdfView(new Uint8Array(await f.arrayBuffer()));
        view?.dispose(); view = v; base = safeFileName(f.name.replace(/\.pdf$/i, ''), 'document'); chosen.clear();
        info.textContent = `${f.name} · ${v.pages.length} page${v.pages.length === 1 ? '' : 's'} · ${formatBytes(f.size)}`;
        const found = v.pages.filter((p) => p.info.photo).length, none = v.pages.length - found;
        status.textContent = found ? `${found} photo${found === 1 ? '' : 's'} found.${none ? ` ${none} page${none === 1 ? ' has' : 's have'} no photo (text pages cannot be turned into pictures here).` : ''}` : 'No photos found in this PDF.';
        grid.replaceChildren(...v.pages.map((p, i) => h('li', { class: 'pcard' },
          h('button', { type: 'button', class: 'pc-sheet', 'aria-label': `Page ${i + 1}${p.info.photo ? '' : ' (no photo)'}`, 'aria-pressed': 'false', disabled: !p.info.photo, style: `border:0;cursor:${p.info.photo ? 'pointer' : 'default'};${p.info.photo ? '' : 'opacity:.5'}`,
            onclick: () => { if (chosen.has(i)) chosen.delete(i); else chosen.add(i); paint(); } },
            pageThumb(p, 0, 'No photo').el, h('span', { class: 'pc-n' }, String(i + 1)), h('span', { class: 'pc-check', 'aria-hidden': 'true' }, icon('check', 16))))));
        quick.hidden = found === 0; if (found) all(); else paint();
      } catch { toast(`${f.name}: not a readable PDF.`); }
    });
    quick.append(h('button', { class: 'chip', type: 'button', onclick: () => all() }, 'All'), h('button', { class: 'chip', type: 'button', onclick: () => { chosen.clear(); paint(); } }, 'None'));
    go.addEventListener('click', () => {
      const ps = photos();
      if (ps.length === 1) download(ps[0].jpeg, name(ps[0]), 'image/jpeg');
      else if (ps.length > 1) download(zipStore(ps.map((p) => ({ name: name(p), data: p.jpeg }))), `${base}-photos.zip`, 'application/zip');
    });
    return toolPage('PDF to photos', close, picker, fileCard('pdf', 'PDF', info, () => picker.click(), 'Choose'),
      h('p', { class: 'hint' }, 'For PDFs made from scans or photos. Saved as stored, no quality lost.'), status, quick, grid, h('div', { class: 'row end' }, go));
  }, 'PDF to photos', () => view?.dispose()).classList.add('full');
}
