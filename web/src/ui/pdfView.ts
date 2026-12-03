import { listPages, type PdfPageInfo } from '../core/pdfimages';
import { h } from '../dom';

/** One page of an opened PDF, ready to show: the stored picture as a blob address (null for a text page, which is drawn as an empty sheet). */
export interface ViewPage { info: PdfPageInfo; url: string | null }
export interface PdfView { pages: ViewPage[]; dispose: () => void }

/** Reads the pages of a PDF for display. Call `dispose` when done to free the pictures. */
export async function loadPdfView(bytes: Uint8Array): Promise<PdfView> {
  const infos = await listPages(bytes);
  const pages = infos.map((info): ViewPage => ({ info, url: info.photo ? URL.createObjectURL(new Blob([info.photo.jpeg as BlobPart], { type: 'image/jpeg' })) : null }));
  return { pages, dispose: () => pages.forEach((p) => p.url && URL.revokeObjectURL(p.url)) };
}

/**
 * A page drawn as a small sheet: its picture if it has one, otherwise an empty sheet with the page number. `turn` is a clockwise turn
 * in degrees added to the page's own; `setTurn` changes it later (the sheet's shape follows). Pass `blank` for an empty page of a given size.
 */
export function pageThumb(page: ViewPage | { blank: [number, number] }, turn = 0, label = ''): { el: HTMLElement; setTurn: (t: number) => void } {
  const blank = 'blank' in page;
  const [w, hh, own] = blank ? [page.blank[0], page.blank[1], 0] : [page.info.width, page.info.height, page.info.turn];
  const img = !blank && page.url ? (h('img', { src: page.url, alt: '', draggable: 'false' }) as HTMLImageElement) : null;
  const el = h('div', { class: 'pthumb' }, img, !img ? h('span', { class: 'pt-lines', 'aria-hidden': 'true' }, label) : null);
  const setTurn = (t: number) => {
    const total = (((own + t) % 360) + 360) % 360, sideways = total % 180 !== 0;
    el.style.setProperty('--ar', String(sideways ? hh / w : w / hh)); // the sheet's shape, as width / height
    if (img) {
      img.style.width = sideways ? `${(w / hh) * 100}%` : '100%'; img.style.height = sideways ? `${(hh / w) * 100}%` : '100%';
      img.style.transform = `translate(-50%, -50%) rotate(${total}deg)`;
    }
  };
  setTurn(turn);
  return { el, setTurn };
}
