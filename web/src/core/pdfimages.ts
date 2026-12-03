import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';

export interface PagePhoto { page: number; jpeg: Uint8Array; width: number; height: number }

const nameOf = (o: unknown): string | null => (o instanceof PDFName ? o.decodeText() : null);
const isDct = (f: unknown): boolean => nameOf(f) === 'DCTDecode' || (f instanceof PDFArray && f.size() === 1 && nameOf(f.lookup(0)) === 'DCTDecode');

/**
 * The JPEG photo of each page of a scanned PDF, exactly as it is stored (nothing is re-encoded, so no quality is lost). A page
 * holds one photo in a PDF made from scans; if it has several, the biggest is taken. `skipped` lists the zero-based pages with
 * no JPEG photo (text pages, or pictures stored another way): turning those into pictures needs a page renderer.
 */
export async function extractPhotos(input: Uint8Array): Promise<{ photos: PagePhoto[]; skipped: number[] }> {
  const doc = await PDFDocument.load(input, { updateMetadata: false });
  const photos: PagePhoto[] = [], skipped: number[] = [];
  doc.getPages().forEach((page, i) => {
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
    if (best) photos.push(best); else skipped.push(i);
  });
  return { photos, skipped };
}
