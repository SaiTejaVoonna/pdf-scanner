/** Sizes of photo that forms ask for, in millimetres. Starting points: the form's own rules come first. */
export const PHOTO_SIZES = [
  { id: 'p3545', label: '35 × 45 mm (India, UK, EU)', w: 35, h: 45 },
  { id: 'p2x2', label: '2 × 2 inch (US)', w: 50.8, h: 50.8 },
  { id: 'p3040', label: '30 × 40 mm', w: 30, h: 40 },
  { id: 'p2535', label: '25 × 35 mm', w: 25, h: 35 },
] as const;
export const PHOTO_DPI = 300;
export const mmToPx = (mm: number, dpi = PHOTO_DPI): number => Math.round((mm / 25.4) * dpi);

/**
 * The part of a picture to cut out: the biggest rectangle of the given width/height `aspect` that fits, made smaller by `zoom`
 * (1 = as big as possible, 3 = a third of the size), centred on (`cx`, `cy`) as fractions of the picture and kept inside it.
 */
export function cropRect(imgW: number, imgH: number, aspect: number, zoom: number, cx: number, cy: number): { sx: number; sy: number; sw: number; sh: number } {
  let sw = imgW, sh = sw / aspect;
  if (sh > imgH) { sh = imgH; sw = sh * aspect; }
  const z = Math.max(1, zoom);
  sw /= z; sh /= z;
  const sx = Math.min(imgW - sw, Math.max(0, cx * imgW - sw / 2)), sy = Math.min(imgH - sh, Math.max(0, cy * imgH - sh / 2));
  return { sx, sy, sw, sh };
}

export type SheetKind = 'p4x6' | 'a4';
export const SHEETS: Record<SheetKind, { label: string; w: number; h: number; margin: number }> = {
  p4x6: { label: '4 × 6 inch print', w: 101.6, h: 152.4, margin: 4 },
  a4: { label: 'A4 sheet', w: 210, h: 297, margin: 8 },
};
const GAP_MM = 2;

/** Top-left corners (in mm) of as many photos as fit on the sheet, row by row, centred on the sheet. */
export function sheetPositions(kind: SheetKind, pw: number, ph: number): { x: number; y: number }[] {
  const s = SHEETS[kind];
  const cols = Math.max(0, Math.floor((s.w - 2 * s.margin + GAP_MM) / (pw + GAP_MM)));
  const rows = Math.max(0, Math.floor((s.h - 2 * s.margin + GAP_MM) / (ph + GAP_MM)));
  const x0 = (s.w - (cols * pw + (cols - 1) * GAP_MM)) / 2, y0 = (s.h - (rows * ph + (rows - 1) * GAP_MM)) / 2;
  const out: { x: number; y: number }[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ x: x0 + c * (pw + GAP_MM), y: y0 + r * (ph + GAP_MM) });
  return out;
}
