import { fillFields, listFields } from '../core/forms';
import { safeFileName } from '../core/pdf';
import { chips, download, formatBytes, h, openDialog, toast } from '../dom';
import { fileCard, toolPage } from './toolPage';

/** Fills in the fields of a fillable PDF form (text boxes, ticks, drop-downs). Shows each field by its name, since the page is not drawn. */
export function openFillForm(): void {
  let file: File | null = null, data: Uint8Array | null = null, flatten = false;
  const values: Record<string, string | boolean> = {};
  openDialog((close) => {
    const picker = h('input', { type: 'file', accept: 'application/pdf,.pdf', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
    const info = h('small', {}, 'Choose a fillable PDF');
    const fields = h('div', { class: 'field-group', hidden: true });
    const status = h('div', { class: 'hint', role: 'status' });
    const go = h('button', { class: 'btn primary', hidden: true }, 'Save filled form');
    const lockChips = chips([{ id: 'open', label: 'Keep editable' }, { id: 'lock', label: 'Lock answers' }], 'open', (id) => { flatten = id === 'lock'; });
    const lock = h('div', { class: 'field', hidden: true }, h('span', {}, 'After saving'), lockChips);
    picker.addEventListener('change', async () => {
      const f = picker.files?.[0]; picker.value = '';
      if (!f) return;
      try {
        const bytes = new Uint8Array(await f.arrayBuffer()), list = await listFields(bytes);
        file = f; data = bytes; for (const k of Object.keys(values)) delete values[k];
        info.textContent = `${f.name} · ${formatBytes(f.size)}`;
        fields.replaceChildren(...list.map((fd) => {
          values[fd.name] = fd.value;
          if (fd.kind === 'check') {
            const el = h('input', { type: 'checkbox', checked: fd.value, onchange: () => { values[fd.name] = el.checked; } }) as HTMLInputElement;
            return h('label', { class: 'field checkrow' }, el, h('span', {}, fd.name));
          }
          if (fd.kind === 'choice') {
            const el = h('select', { onchange: () => { values[fd.name] = el.value; } }, h('option', { value: '' }, '(none)'), ...fd.options.map((o) => h('option', { value: o, selected: o === fd.value }, o))) as HTMLSelectElement;
            return h('label', { class: 'field' }, fd.name, el);
          }
          const el = h('input', { type: 'text', value: fd.value, ...(fd.maxLength ? { maxlength: String(fd.maxLength) } : {}), oninput: () => { values[fd.name] = el.value; } }) as HTMLInputElement;
          return h('label', { class: 'field' }, fd.name, el);
        }));
        const any = list.length > 0;
        fields.hidden = !any; go.hidden = !any; lock.hidden = !any;
        status.textContent = any ? `${list.length} field${list.length === 1 ? '' : 's'}.` : 'This PDF has no fillable fields.';
      } catch { toast(`${f.name}: not a readable PDF.`); }
    });
    go.addEventListener('click', async () => {
      if (!data || !file) return;
      go.disabled = true;
      try {
        const r = await fillFields(data, values, flatten);
        download(r.bytes, `${safeFileName(file.name.replace(/\.pdf$/i, ''), 'form')}-filled.pdf`);
        status.textContent = `Saved · ${formatBytes(r.bytes.length)}${r.failed.length ? `. Could not fill: ${r.failed.join(', ')}.` : ''}`;
      } catch { status.textContent = 'Could not fill this PDF.'; }
      finally { go.disabled = false; }
    });
    return toolPage('Fill form', close, picker, fileCard('pdf', 'PDF', info, () => picker.click(), 'Choose'),
      h('p', { class: 'hint' }, 'Fields use the names the form gives them.'), fields, lock, status, h('div', { class: 'row end' }, go));
  }, 'Fill form').classList.add('full');
}
