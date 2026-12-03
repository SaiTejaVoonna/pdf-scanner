import { toPixels, type Unit } from '../core/sizing';
import { chips, h } from '../dom';

/** A size that online forms often ask for. Starting points: the form's own rules always come first. */
export interface DimPreset { id: string; label: string; w: number; h: number; unit: Unit; dpi: number; max: string; min: string }
const P = (id: string, label: string, w: number, hh: number, unit: Unit, max = '', min = ''): DimPreset => ({ id, label, w, h: hh, unit, dpi: 300, max, min });
export const FORM_PRESETS: DimPreset[] = [
  P('passport', 'Passport 35×45 mm', 35, 45, 'mm'),
  P('us2', 'Visa 2×2 in', 2, 2, 'in'),
  P('ph200', 'Photo 200×230 px', 200, 230, 'px'),
  P('ph100', 'Photo 100×120 px', 100, 120, 'px'),
  P('ph300', 'Photo 300×400 px', 300, 400, 'px'),
  P('id600', 'Square 600×600 px', 600, 600, 'px'),
  P('sig140', 'Signature 140×60 px', 140, 60, 'px', '50'),
  P('sig200', 'Signature 200×80 px', 200, 80, 'px', '50'),
  P('idcard', 'ID card 85.6×54 mm', 85.6, 54, 'mm'),
  P('a4', 'A4 page, 150 dpi', 210, 297, 'mm'),
];
/** The ones that are photos of a face. */
export const PHOTO_PRESETS = FORM_PRESETS.filter((p) => ['passport', 'us2', 'ph200', 'ph100', 'ph300', 'id600'].includes(p.id));
FORM_PRESETS.find((p) => p.id === 'a4')!.dpi = 150;

const UNITS: Unit[] = ['px', 'mm', 'cm', 'in'];

/** Width, height, unit and DPI inputs. `size()` gives the pixels, or null when the numbers do not make a usable size. */
export function dimPicker(initial: DimPreset, onChange: () => void) {
  let unit: Unit = initial.unit;
  const wIn = h('input', { type: 'number', min: '1', step: 'any', value: String(initial.w), 'aria-label': 'Width', oninput: () => onChange() }) as HTMLInputElement;
  const hIn = h('input', { type: 'number', min: '1', step: 'any', value: String(initial.h), 'aria-label': 'Height', oninput: () => onChange() }) as HTMLInputElement;
  const dpiIn = h('input', { type: 'number', min: '50', max: '1200', step: '1', value: String(initial.dpi), 'aria-label': 'DPI (dots per inch)', oninput: () => onChange() }) as HTMLInputElement;
  const dpiField = h('label', { class: 'field', hidden: unit === 'px' }, 'DPI (dots per inch)', dpiIn);
  const unitChips = chips(UNITS.map((u) => ({ id: u, label: u })), unit, (id) => { unit = id; dpiField.hidden = id === 'px'; onChange(); });
  const el = h('div', { class: 'field-group' },
    h('div', { class: 'row size-row' }, h('label', { class: 'field' }, 'Width', wIn), h('label', { class: 'field' }, 'Height', hIn)),
    h('div', { class: 'field' }, h('span', {}, 'Unit'), unitChips), dpiField);
  return {
    el,
    unit: () => unit,
    size(): [number, number] | null {
      const w = Number(wIn.value), hh = Number(hIn.value), dpi = Number(dpiIn.value);
      if (!(w > 0) || !(hh > 0) || (unit !== 'px' && !(dpi >= 50))) return null;
      const pw = toPixels(w, unit, dpi), ph = toPixels(hh, unit, dpi);
      return pw >= 16 && ph >= 16 && pw <= 10000 && ph <= 10000 ? [pw, ph] : null;
    },
    /** Millimetres on paper, for print sheets (null when the size is in pixels only). */
    mm(): [number, number] | null {
      if (unit === 'px') return null;
      const k = unit === 'mm' ? 1 : unit === 'cm' ? 10 : 25.4;
      return [Number(wIn.value) * k, Number(hIn.value) * k];
    },
    apply(p: DimPreset) {
      wIn.value = String(p.w); hIn.value = String(p.h); dpiIn.value = String(p.dpi); unit = p.unit; dpiField.hidden = unit === 'px';
      unitChips.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-checked', String(UNITS[i] === unit)));
      onChange();
    },
  };
}

const CAPS = [{ id: '0', label: 'No limit' }, { id: '20', label: '20 KB' }, { id: '50', label: '50 KB' }, { id: '100', label: '100 KB' }, { id: '200', label: '200 KB' }, { id: '500', label: '500 KB' }, { id: '1000', label: '1 MB' }, { id: 'custom', label: 'Custom' }];

/** "Largest file" as one tap (20 KB to 1 MB) or a typed number in KB. `kb()` is the limit in KB or null. */
export function capPicker(label = 'Largest file') {
  const input = h('input', { type: 'number', min: '1', step: 'any', placeholder: 'KB', 'aria-label': `${label} in KB` }) as HTMLInputElement;
  const field = h('label', { class: 'field', hidden: true }, `${label} (KB)`, input);
  let ch: HTMLElement;
  const mark = (id: string) => ch.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-checked', String(CAPS[i].id === id)));
  ch = chips(CAPS, '0', (id) => { if (id === 'custom') { field.hidden = false; input.focus(); } else { field.hidden = true; input.value = id === '0' ? '' : id; } });
  return {
    el: h('div', { class: 'field' }, h('span', {}, label), ch, field),
    input,
    kb: (): number | null => { const v = Number(input.value); return input.value && v > 0 ? v : null; },
    /** Set from a preset: a value with its own chip selects that chip, anything else opens the typed field. */
    set(v: string) {
      input.value = v;
      const id = v === '' ? '0' : CAPS.some((c) => c.id === v) ? v : 'custom';
      mark(id); field.hidden = id !== 'custom';
    },
  };
}
