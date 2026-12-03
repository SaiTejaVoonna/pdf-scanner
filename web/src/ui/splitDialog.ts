import { safeFileName } from '../core/pdf';
import { extractPages, formatRanges, parseRanges } from '../core/split';
import { zipStore } from '../core/zip';
import { fileCard, toolPage } from './toolPage';
import { icon } from './icons';
import { chips, download, formatBytes, h, openDialog, toast } from '../dom';
import { loadPdfView, pageThumb, type PdfView } from './pdfView';

/** Keeps the pages you tap as a new PDF, or saves every page as its own file (in a ZIP). Nothing is re-rendered. */
export function openSplit(): void {
  let file: File | null = null, data: Uint8Array | null = null, view: PdfView | null = null, count = 0, mode: 'keep' | 'each' = 'keep';
  const selected = new Set<number>();
  openDialog((close) => {
    const picker = h('input', { type: 'file', accept: 'application/pdf,.pdf', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
    const info = h('small', {}, 'Choose a PDF');
    const grid = h('ul', { class: 'pgrid', 'aria-label': 'Pages' });
    const pages = h('input', { type: 'text', placeholder: 'For example 1-3, 5', inputmode: 'numeric', 'aria-label': 'Pages to keep' }) as HTMLInputElement;
    const pagesField = h('label', { class: 'field' }, 'Pages to keep', pages);
    const status = h('div', { class: 'hint', role: 'status' });
    const go = h('button', { class: 'btn primary', disabled: true }, 'Save');
    const quick = h('div', { class: 'chips', hidden: true });
    const sync = () => { pages.value = formatRanges([...selected]); go.disabled = !file || (mode === 'keep' && selected.size === 0); };
    const paint = () => {
      grid.querySelectorAll<HTMLElement>('.pc-sheet').forEach((el, i) => { el.dataset.selected = String(selected.has(i)); el.setAttribute('aria-pressed', String(selected.has(i))); });
      sync();
    };
    const build = () => {
      grid.replaceChildren(...view!.pages.map((p, i) => h('li', { class: 'pcard' },
        h('button', { type: 'button', class: 'pc-sheet', 'aria-label': `Page ${i + 1}`, 'aria-pressed': 'false', style: 'border:0;cursor:pointer', onclick: () => { if (selected.has(i)) selected.delete(i); else selected.add(i); paint(); } },
          pageThumb(p, 0, `Page ${i + 1}`).el, h('span', { class: 'pc-n' }, String(i + 1)), h('span', { class: 'pc-check', 'aria-hidden': 'true' }, icon('check', 16))))));
      paint();
    };
    const pick = (f: (i: number) => boolean) => { selected.clear(); for (let i = 0; i < count; i++) if (f(i)) selected.add(i); paint(); };
    quick.append(
      h('button', { class: 'chip', type: 'button', onclick: () => pick(() => true) }, 'All'), h('button', { class: 'chip', type: 'button', onclick: () => pick(() => false) }, 'None'),
      h('button', { class: 'chip', type: 'button', onclick: () => pick((i) => i % 2 === 0) }, 'Odd pages'), h('button', { class: 'chip', type: 'button', onclick: () => pick((i) => i % 2 === 1) }, 'Even pages'));
    pages.addEventListener('input', () => {
      const r = parseRanges(pages.value, count);
      if ('error' in r) { status.textContent = r.error; go.disabled = true; return; }
      status.textContent = '';
      selected.clear(); r.pages.forEach((i) => selected.add(i));
      grid.querySelectorAll<HTMLElement>('.pc-sheet').forEach((el, i) => { el.dataset.selected = String(selected.has(i)); el.setAttribute('aria-pressed', String(selected.has(i))); });
      go.disabled = selected.size === 0;
    });
    picker.addEventListener('change', async () => {
      const f = picker.files?.[0]; picker.value = '';
      if (!f) return;
      try {
        const bytes = new Uint8Array(await f.arrayBuffer()), v = await loadPdfView(bytes);
        view?.dispose(); view = v; file = f; data = bytes; count = v.pages.length; selected.clear();
        info.textContent = `${f.name} · ${count} page${count === 1 ? '' : 's'} · ${formatBytes(f.size)}`; status.textContent = '';
        quick.hidden = false; build();
      } catch { toast(`${f.name}: not a readable PDF.`); }
    });
    go.addEventListener('click', async () => {
      if (!file || !data) return;
      const base = safeFileName(file.name.replace(/\.pdf$/i, ''), 'document');
      go.disabled = true;
      try {
        if (mode === 'keep') {
          const r = parseRanges(pages.value, count);
          if ('error' in r) { status.textContent = r.error; return; }
          const out = await extractPages(data, r.pages);
          download(out, `${base}-pages.pdf`); status.textContent = `${r.pages.length} page${r.pages.length === 1 ? '' : 's'} · ${formatBytes(out.length)}`;
        } else {
          const files: { name: string; data: Uint8Array }[] = [];
          for (let i = 0; i < count; i++) { status.textContent = `Page ${i + 1} of ${count}…`; files.push({ name: `${base}-${String(i + 1).padStart(String(count).length, '0')}.pdf`, data: await extractPages(data, [i]) }); }
          download(zipStore(files), `${base}-pages.zip`, 'application/zip'); status.textContent = `${count} files saved in a ZIP.`;
        }
      } catch { status.textContent = 'Could not split this PDF.'; }
      finally { sync(); if (mode === 'each') go.disabled = !file; }
    });
    const modeChips = chips([{ id: 'keep' as const, label: 'Keep some pages' }, { id: 'each' as const, label: 'Every page on its own' }], mode, (id) => { mode = id; pagesField.hidden = quick.hidden = grid.hidden = id !== 'keep'; if (file) { go.disabled = id === 'keep' && selected.size === 0; } });
    return toolPage('Split PDF', close, picker,
      fileCard('pdf', 'PDF', info, () => picker.click(), 'Change'),
      modeChips, quick, grid, pagesField, status, h('div', { class: 'row end' }, go));
  }, 'Split PDF', () => view?.dispose()).classList.add('full');
}
