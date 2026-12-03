import { ORDER_PRESETS, parseOrder, rearrangePdf, type Turn } from '../core/rearrange';
import { pageCount, safeFileName } from '../core/pdf';
import { fileCard, toolPage } from './toolPage';
import { chips, download, formatBytes, h, openDialog, toast } from '../dom';

const TURNS: { id: string; label: string; deg: Turn }[] = [
  { id: 't0', label: 'No turn', deg: 0 }, { id: 't90', label: '90° right', deg: 90 }, { id: 't180', label: 'Upside down', deg: 180 }, { id: 't270', label: '90° left', deg: 270 },
];

/** Puts the pages of a PDF in a new order, drops some, repeats some, and turns them. Pages are copied, not re-rendered. */
export function openOrganise(): void {
  let file: File | null = null, data: Uint8Array | null = null, count = 0, turn: Turn = 0, trim = 0;
  openDialog((close) => {
    const picker = h('input', { type: 'file', accept: 'application/pdf,.pdf', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
    const info = h('small', {}, 'Choose a PDF');
    const order = h('input', { type: 'text', placeholder: 'For example 3, 1, 2', inputmode: 'numeric', 'aria-label': 'New page order' });
    const orderField = h('label', { class: 'field' }, 'New page order', order);
    const status = h('div', { class: 'hint', role: 'status' });
    const go = h('button', { class: 'btn primary', disabled: true }, 'Save');
    const preset = (kind: keyof typeof ORDER_PRESETS) => { if (count) { order.value = ORDER_PRESETS[kind](count); status.textContent = ''; } };
    const quick = h('div', { class: 'chips' },
      ...([['reverse', 'Reverse'], ['odd', 'Odd pages'], ['even', 'Even pages']] as const).map(([k, label]) => h('button', { class: 'chip', type: 'button', onclick: () => preset(k) }, label)),
      h('button', { class: 'chip', type: 'button', onclick: () => { order.value = `${order.value.trim()}${order.value.trim() ? ', ' : ''}blank`; } }, 'Add blank page'));
    picker.addEventListener('change', async () => {
      const f = picker.files?.[0]; picker.value = '';
      if (!f) return;
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        count = await pageCount(bytes); file = f; data = bytes;
        order.value = Array.from({ length: count }, (_, i) => i + 1).join(', ');
        info.textContent = `${f.name} · ${count} page${count === 1 ? '' : 's'} · ${formatBytes(f.size)}`; go.disabled = false; status.textContent = '';
      } catch { toast(`${f.name}: not a readable PDF.`); }
    });
    go.addEventListener('click', async () => {
      if (!file || !data) return;
      const r = parseOrder(order.value, count);
      if ('error' in r) { status.textContent = r.error; return; }
      go.disabled = true;
      try {
        const out = await rearrangePdf(data, r.pages, turn, trim);
        download(out, `${safeFileName(file.name.replace(/\.pdf$/i, ''), 'document')}-rearranged.pdf`);
        status.textContent = `${r.pages.length} page${r.pages.length === 1 ? '' : 's'} · ${formatBytes(out.length)}`;
      } catch { status.textContent = 'Could not rearrange this PDF.'; }
      finally { go.disabled = false; }
    });
    const turnChips = chips(TURNS.map((t) => ({ id: t.id, label: t.label })), 't0', (id) => { turn = TURNS.find((t) => t.id === id)!.deg; });
    const trimChips = chips([{ id: 'm0', label: 'None' }, { id: 'm5', label: '5 mm' }, { id: 'm10', label: '10 mm' }, { id: 'm20', label: '20 mm' }], 'm0', (id) => { trim = Number(id.slice(1)); });
    return toolPage('Rearrange pages', close, picker,
      fileCard('pdf', 'PDF', info, () => picker.click(), 'Change'),
      orderField, quick,
      h('p', { class: 'hint' }, 'Type pages in the order you want. Skip one to remove it, repeat one to copy it. 5-1 counts down; blank adds an empty page.'),
      h('div', { class: 'field' }, h('span', {}, 'Turn every page'), turnChips),
      h('div', { class: 'field' }, h('span', {}, 'Trim every edge by'), trimChips),
      status, h('div', { class: 'row end' }, go));
  }, 'Rearrange pages').classList.add('full');
}
