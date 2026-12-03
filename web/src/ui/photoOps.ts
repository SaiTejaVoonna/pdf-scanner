export type Turn = 0 | 90 | 180 | 270;

/** The photo turned clockwise by `turn` degrees and optionally mirrored left-right, on a new canvas (scaled down to `maxSide` when given). */
export function orient(bmp: ImageBitmap, turn: Turn, flip: boolean, maxSide = 0): HTMLCanvasElement {
  const sideways = turn % 180 !== 0;
  const k = maxSide > 0 ? Math.min(1, maxSide / Math.max(bmp.width, bmp.height)) : 1;
  const w = Math.max(1, Math.round(bmp.width * k)), hh = Math.max(1, Math.round(bmp.height * k));
  const c = document.createElement('canvas');
  c.width = sideways ? hh : w; c.height = sideways ? w : hh;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.translate(c.width / 2, c.height / 2); g.rotate((turn * Math.PI) / 180); if (flip) g.scale(-1, 1);
  g.drawImage(bmp, -w / 2, -hh / 2, w, hh);
  return c;
}

export const turned = (t: Turn, by: 90 | -90): Turn => ((((t + by) % 360) + 360) % 360) as Turn;
