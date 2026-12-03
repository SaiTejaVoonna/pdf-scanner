import { safeFileName } from '../core/pdf';
import { INFO_FIELDS, readInfo, stripInfo, writeInfo, type PdfInfo } from '../core/pdfinfo';
import { fileCard, toolPage } from './toolPage';
import { download, formatBytes, h, openDialog, toast } from '../dom';

/** Shows who a PDF says made it, lets you change those details, or removes them all before you share it. */
export function openDetails(): void {
  let file: File | null = null, data: Uint8Array | null = null;
  openDialog((close) => {
    const picker = h('input', { type: 'file', accept: 'application/pdf,.pdf', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
    const info = h('small', {}, 'Choose a PDF');
    const inputs = new Map<keyof PdfInfo, HTMLInputElement>();
    const fields = h('div', { class: 'field-group', hidden: true }, ...INFO_FIELDS.map((f) => {
      const el = h('input', { type: 'text', maxlength: '200', 'aria-label': f.label }) as HTMLInputElement; inputs.set(f.key, el);
      return h('label', { class: 'field' }, f.label, el);
    }));
    const status = h('div', { class: 'hint', role: 'status' });
    const save = h('button', { class: 'btn primary', hidden: true }, 'Save details');
    const wipe = h('button', { class: 'btn', hidden: true }, 'Remove all details');
    const out = (suffix: string) => `${safeFileName((file?.name ?? 'document').replace(/\.pdf$/i, ''), 'document')}-${suffix}.pdf`;
    picker.addEventListener('change', async () => {
      const f = picker.files?.[0]; picker.value = '';
      if (!f) return;
      try {
        const bytes = new Uint8Array(await f.arrayBuffer()), d = await readInfo(bytes);
        file = f; data = bytes;
        for (const [k, el] of inputs) el.value = d[k];
        info.textContent = `${f.name} · ${d.pages} page${d.pages === 1 ? '' : 's'} · ${formatBytes(f.size)}`;
        fields.hidden = save.hidden = wipe.hidden = false; status.textContent = INFO_FIELDS.some((x) => d[x.key]) ? '' : 'This PDF has no details stored.';
      } catch { toast(`${f.name}: not a readable PDF.`); }
    });
    save.addEventListener('click', async () => {
      if (!data) return;
      try { const o = await writeInfo(data, Object.fromEntries([...inputs].map(([k, el]) => [k, el.value]))); download(o, out('details')); status.textContent = `Saved · ${formatBytes(o.length)}`; }
      catch { status.textContent = 'Could not save this PDF.'; }
    });
    wipe.addEventListener('click', async () => {
      if (!data) return;
      try { const o = await stripInfo(data); for (const el of inputs.values()) el.value = ''; download(o, out('clean')); status.textContent = `All details removed · ${formatBytes(o.length)}`; }
      catch { status.textContent = 'Could not clean this PDF.'; }
    });
    return toolPage('PDF details', close, picker, fileCard('pdf', 'PDF', info, () => picker.click(), 'Choose'),
      h('p', { class: 'hint' }, 'Edit who made the PDF, or remove it all before sharing.'),
      fields, status, h('div', { class: 'row end' }, wipe, save));
  }, 'PDF details').classList.add('full');
}
