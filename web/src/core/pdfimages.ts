import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, type PDFPage } from 'pdf-lib';

export interface PagePhoto { page: number; jpeg: Uint8Array; width: number; height: number }

const nameOf = (o: unknown): string | null => (o instanceof PDFName ? o.decodeText() : null);
const isDct = (f: unknown): boolean => nameOf(f) === 'DCTDecode' || (f instanceof PDFArray && f.size() === 1 && nameOf(f.lookup(0)) === 'DCTDecode');

/** The biggest stored JPEG of a page, or null when the page has none. */
function photoOf(page: PDFPage, i: number): PagePhoto | null {
  let best: PagePhoto | null = null;
  const xobjects = page.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict);
  for (const [, ref] of xobjects?.entries() ?? []) {
    const obj = xobjects!.context.lookup(ref);
    if (!(obj instanceof PDFRawStream)) continue;
    const d = obj.dict;
    if (nameOf(d.get(PDFName.of('Subtype'))) !== 'Image' || !isDct(d.lookup(PDFName.of('Filter')))) continue;
    if (nameOf(d.lookup(PDFName.of('ColorSpace'))) === 'DeviceCMYK') continue; // browsers show a CMYK JPEG wrongly
    const width = d.lookup(PDFName.of('Width'), PDFNumber).asNumber(), height = d.lookup(PDFName.of('Height'), PDFNumber).asNumber();
    if (!best || obj.contents.length > best.jpeg.length) best = { page: i, jpeg: obj.contents, width, height };
  }
  return best;
}

/**
 * The JPEG photo of each page of a scanned PDF, exactly as it is stored (nothing is re-encoded, so no quality is lost). A page
 * holds one photo in a PDF made from scans; if it has several, the biggest is taken. `skipped` lists the zero-based pages with
 * no JPEG photo (text pages, or pictures stored another way): turning those into pictures needs a page renderer.
 */
export async function extractPhotos(input: Uint8Array): Promise<{ photos: PagePhoto[]; skipped: number[] }> {
  const doc = await PDFDocument.load(input, { updateMetadata: false });
  const photos: PagePhoto[] = [], skipped: number[] = [];
  doc.getPages().forEach((page, i) => { const b = photoOf(page, i); if (b) photos.push(b); else skipped.push(i); });
  return { photos, skipped };
}

export interface PdfPageInfo { index: number; width: number; height: number; /** Turn already in the file, in degrees. */ turn: number; /** The stored picture of the page, when it has one: used to show the page. */ photo: PagePhoto | null }

/** Size, turn and picture of every page, so a tool can show the pages (a page without a stored picture can only be shown as an empty sheet). */
export async function listPages(input: Uint8Array): Promise<PdfPageInfo[]> {
  const doc = await PDFDocument.load(input, { updateMetadata: false });
  return doc.getPages().map((p, i) => ({ index: i, width: p.getWidth(), height: p.getHeight(), turn: p.getRotation().angle, photo: photoOf(p, i) }));
}
