import { safeFileName } from '../core/pdf';
import { extractPhotos, type PagePhoto } from '../core/pdfimages';
import { zipStore } from '../core/zip';
import { fileCard, toolPage } from './toolPage';
import { download, formatBytes, h, openDialog, toast } from '../dom';

/** Saves the photo of each page of a scanned PDF as a JPEG file, with no loss of quality. */
export function openPdfPhotos(): void {
  let base = 'document', photos: PagePhoto[] = [];
  openDialog((close) => {
    const picker = h('input', { type: 'file', accept: 'application/pdf,.pdf', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
    const info = h('small', {}, 'Choose a scanned PDF');
    const status = h('div', { class: 'hint', role: 'status' });
    const go = h('button', { class: 'btn primary', hidden: true }, 'Save photos');
    const name = (p: PagePhoto) => `${base}-page-${String(p.page + 1).padStart(String(Math.max(...photos.map((x) => x.page + 1))).length, '0')}.jpg`;
    picker.addEventListener('change', async () => {
      const f = picker.files?.[0]; picker.value = '';
      if (!f) return;
      try {
        const r = await extractPhotos(new Uint8Array(await f.arrayBuffer()));
        base = safeFileName(f.name.replace(/\.pdf$/i, ''), 'document'); photos = r.photos;
        info.textContent = `${f.name} · ${formatBytes(f.size)}`;
        const skipped = r.skipped.length ? ` ${r.skipped.length} page${r.skipped.length === 1 ? ' has' : 's have'} no photo (text pages cannot be turned into pictures here): ${r.skipped.slice(0, 12).map((i) => i + 1).join(', ')}${r.skipped.length > 12 ? '…' : ''}.` : '';
        status.textContent = photos.length ? `${photos.length} photo${photos.length === 1 ? '' : 's'} found.${skipped}` : `No photos found in this PDF.${skipped}`;
        go.hidden = photos.length === 0; go.textContent = photos.length === 1 ? 'Save photo' : 'Save all in a ZIP';
      } catch { toast(`${f.name}: not a readable PDF.`); }
    });
    go.addEventListener('click', () => {
      if (photos.length === 1) download(photos[0].jpeg, name(photos[0]), 'image/jpeg');
      else download(zipStore(photos.map((p) => ({ name: name(p), data: p.jpeg }))), `${base}-photos.zip`, 'application/zip');
    });
    return toolPage('PDF to photos', close, picker, fileCard('pdf', 'PDF', info, () => picker.click(), 'Choose'),
      h('p', { class: 'hint' }, 'For PDFs made from scans or photos. Saved as stored, no quality lost.'), status, h('div', { class: 'row end' }, go));
  }, 'PDF to photos').classList.add('full');
}
