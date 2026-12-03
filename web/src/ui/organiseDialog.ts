import { applyPlan, BLANK, type PlanItem, type Turn } from '../core/rearrange';
import { safeFileName } from '../core/pdf';
import { fileCard, toolPage } from './toolPage';
import { icon } from './icons';
import { chips, download, formatBytes, h, openDialog, toast } from '../dom';
import { loadPdfView, pageThumb, type PdfView } from './pdfView';

interface Card { id: number; src: number; turn: Turn }

/**
 * Rearrange pages by looking at them: every page is a card you can turn, move, copy or remove, and "Add blank page" adds an empty one.
 * Pages are copied, not re-rendered, so text and quality are untouched. A page without a stored picture (a text page) shows as an empty sheet.
 */
export function openOrganise(): void {
  let file: File | null = null, data: Uint8Array | null = null, view: PdfView | null = null, trim = 0;
  let cards: Card[] = [], nextId = 1;
  openDialog((close) => {
    const picker = h('input', { type: 'file', accept: 'application/pdf,.pdf', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
    const info = h('small', {}, 'Choose a PDF');
    const grid = h('ul', { class: 'pgrid', 'aria-label': 'Pages' });
    const status = h('div', { class: 'hint', role: 'status' });
    const go = h('button', { class: 'btn primary', disabled: true }, 'Save');
    const tools = h('div', { class: 'chips', hidden: true });
    const sizeOf = (src: number): [number, number] => { const p = view!.pages[Math.max(0, src)]; return p ? [p.info.width, p.info.height] : [595.28, 841.89]; };

    const btn = (label: string, ic: Parameters<typeof icon>[0], run: () => void, opts: { flip?: boolean; disabled?: boolean; danger?: boolean } = {}) =>
      h('button', { type: 'button', class: `pc-btn${opts.danger ? ' danger' : ''}${opts.flip ? ' flip' : ''}`, 'aria-label': label, disabled: opts.disabled, onclick: run }, icon(ic, 18));
    const draw = () => {
      go.disabled = cards.length === 0 || cards.every((c) => c.src === BLANK);
      status.textContent = cards.length ? `${cards.length} page${cards.length === 1 ? '' : 's'}` : 'No pages left.';
      grid.replaceChildren(...cards.map((c, i) => {
        const n = i + 1;
        let prevSize: [number, number] = i > 0 ? sizeOf(cards[i - 1].src === BLANK ? 0 : cards[i - 1].src) : [595.28, 841.89];
        const thumb = c.src === BLANK ? pageThumb({ blank: prevSize }, 0, 'Blank') : pageThumb(view!.pages[c.src], c.turn, `Page ${c.src + 1}`);
        const move = (d: number) => { const j = i + d; if (j < 0 || j >= cards.length) return; [cards[i], cards[j]] = [cards[j], cards[i]]; draw(); };
        const rot = (d: number) => { c.turn = ((((c.turn + d) % 360) + 360) % 360) as Turn; draw(); };
        return h('li', { class: 'pcard' },
          h('div', { class: 'pc-sheet' }, thumb.el, h('span', { class: 'pc-n' }, String(n)), c.src === BLANK ? h('span', { class: 'pc-tag' }, 'Blank') : null),
          h('div', { class: 'pc-bar' },
            c.src === BLANK ? h('span', {}) : btn(`Rotate page ${n} left`, 'rotate', () => rot(-90), { flip: true }),
            c.src === BLANK ? h('span', {}) : btn(`Rotate page ${n} right`, 'rotate', () => rot(90)),
            btn(`Move page ${n} earlier`, 'chevron-left', () => move(-1), { disabled: i === 0 }),
            btn(`Move page ${n} later`, 'chevron-right', () => move(1), { disabled: i === cards.length - 1 }),
            c.src === BLANK ? h('span', {}) : btn(`Copy page ${n}`, 'plus', () => { cards.splice(i + 1, 0, { id: nextId++, src: c.src, turn: c.turn }); draw(); }),
            btn(`Remove page ${n}`, 'trash', () => { cards.splice(i, 1); draw(); }, { danger: true })));
      }));
    };
    const reset = () => { cards = view!.pages.map((p) => ({ id: nextId++, src: p.info.index, turn: 0 as Turn })); draw(); };

    picker.addEventListener('change', async () => {
      const f = picker.files?.[0]; picker.value = '';
      if (!f) return;
      try {
        const bytes = new Uint8Array(await f.arrayBuffer()), v = await loadPdfView(bytes);
        view?.dispose(); view = v; file = f; data = bytes;
        info.textContent = `${f.name} · ${v.pages.length} page${v.pages.length === 1 ? '' : 's'} · ${formatBytes(f.size)}`;
        tools.hidden = false; reset();
      } catch { toast(`${f.name}: not a readable PDF.`); }
    });
    tools.append(
      h('button', { class: 'chip', type: 'button', onclick: () => { cards.reverse(); draw(); } }, 'Reverse'),
      h('button', { class: 'chip', type: 'button', onclick: () => { cards.push({ id: nextId++, src: BLANK, turn: 0 }); draw(); } }, 'Add blank page'),
      h('button', { class: 'chip', type: 'button', onclick: () => { for (const c of cards) if (c.src !== BLANK) c.turn = (((c.turn + 90) % 360) as Turn); draw(); } }, 'Rotate all'),
      h('button', { class: 'chip', type: 'button', onclick: () => reset() }, 'Start over'));
    go.addEventListener('click', async () => {
      if (!file || !data) return;
      go.disabled = true;
      try {
        const plan: PlanItem[] = cards.map((c) => ({ src: c.src, turn: c.turn }));
        const out = await applyPlan(data, plan, trim);
        download(out, `${safeFileName(file.name.replace(/\.pdf$/i, ''), 'document')}-rearranged.pdf`);
        status.textContent = `Saved · ${plan.length} page${plan.length === 1 ? '' : 's'} · ${formatBytes(out.length)}`;
      } catch { status.textContent = 'Could not rearrange this PDF.'; }
      finally { draw0(); }
    });
    const draw0 = () => { go.disabled = cards.length === 0 || cards.every((c) => c.src === BLANK); };
    const trimChips = chips([{ id: 'm0', label: 'None' }, { id: 'm5', label: '5 mm' }, { id: 'm10', label: '10 mm' }, { id: 'm20', label: '20 mm' }], 'm0', (id) => { trim = Number(id.slice(1)); });
    return toolPage('Rearrange pages', close, picker,
      fileCard('pdf', 'PDF', info, () => picker.click(), 'Choose'),
      tools, grid,
      h('div', { class: 'field' }, h('span', {}, 'Trim every edge by'), trimChips),
      status, h('div', { class: 'row end' }, go));
  }, 'Rearrange pages', () => view?.dispose()).classList.add('full');
}
