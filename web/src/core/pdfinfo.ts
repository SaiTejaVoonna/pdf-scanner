import { PDFDict, PDFDocument, PDFHexString, PDFName } from 'pdf-lib';

/** The document's information dictionary, made when the file has none. */
function infoDict(d: PDFDocument): PDFDict {
  const ref = d.context.trailerInfo.Info;
  const found = ref ? d.context.lookupMaybe(ref, PDFDict) : undefined;
  if (found) return found;
  const fresh = d.context.obj({});
  d.context.trailerInfo.Info = d.context.register(fresh);
  return fresh;
}

export interface PdfInfo { title: string; author: string; subject: string; keywords: string; creator: string; producer: string }
export const INFO_FIELDS: { key: keyof PdfInfo; label: string; pdf: string }[] = [
  { key: 'title', label: 'Title', pdf: 'Title' }, { key: 'author', label: 'Author', pdf: 'Author' }, { key: 'subject', label: 'Subject', pdf: 'Subject' },
  { key: 'keywords', label: 'Keywords', pdf: 'Keywords' }, { key: 'creator', label: 'Made with', pdf: 'Creator' }, { key: 'producer', label: 'Converted by', pdf: 'Producer' },
];

/** The details stored in a PDF (who made it, with what) and its page count. */
export async function readInfo(input: Uint8Array): Promise<PdfInfo & { pages: number }> {
  const d = await PDFDocument.load(input, { updateMetadata: false });
  return { title: d.getTitle() ?? '', author: d.getAuthor() ?? '', subject: d.getSubject() ?? '', keywords: d.getKeywords() ?? '', creator: d.getCreator() ?? '', producer: d.getProducer() ?? '', pages: d.getPageCount() };
}

/** Sets the given details; an empty value removes that detail. Dates and the pages are left as they are. */
export async function writeInfo(input: Uint8Array, info: Partial<PdfInfo>): Promise<Uint8Array> {
  const d = await PDFDocument.load(input, { updateMetadata: false });
  const dict = infoDict(d);
  for (const f of INFO_FIELDS) {
    const v = info[f.key];
    if (v === undefined) continue;
    if (v.trim()) dict.set(PDFName.of(f.pdf), PDFHexString.fromText(v.trim()));
    else dict.delete(PDFName.of(f.pdf));
  }
  return d.save();
}

/** Removes every detail (title, author, tools, dates) and the extra XML details, for sharing without a trace of who made it. */
export async function stripInfo(input: Uint8Array): Promise<Uint8Array> {
  const d = await PDFDocument.load(input, { updateMetadata: false });
  const dict = infoDict(d);
  for (const k of dict.keys()) dict.delete(k);
  d.catalog.delete(PDFName.of('Metadata'));
  return d.save();
}
