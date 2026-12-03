import { PDFCheckBox, PDFDocument, PDFDropdown, PDFOptionList, PDFRadioGroup, PDFTextField } from 'pdf-lib';

export type FormFieldInfo =
  | { name: string; kind: 'text'; value: string; maxLength?: number }
  | { name: string; kind: 'check'; value: boolean }
  | { name: string; kind: 'choice'; value: string; options: string[] };

/** The fields a fillable PDF form has: text boxes, tick boxes, drop-downs and radio buttons. An empty list means it is not a form. */
export async function listFields(input: Uint8Array): Promise<FormFieldInfo[]> {
  const doc = await PDFDocument.load(input, { updateMetadata: false });
  const out: FormFieldInfo[] = [];
  for (const f of doc.getForm().getFields()) {
    const name = f.getName();
    if (f instanceof PDFTextField) out.push({ name, kind: 'text', value: f.getText() ?? '', maxLength: f.getMaxLength() });
    else if (f instanceof PDFCheckBox) out.push({ name, kind: 'check', value: f.isChecked() });
    else if (f instanceof PDFRadioGroup) out.push({ name, kind: 'choice', value: f.getSelected() ?? '', options: f.getOptions() });
    else if (f instanceof PDFDropdown || f instanceof PDFOptionList) out.push({ name, kind: 'choice', value: f.getSelected()[0] ?? '', options: f.getOptions() });
  }
  return out;
}

/**
 * Fills the form. Returns the new PDF and the names of fields that could not take their value (for example a letter the form's
 * font cannot draw). With `flatten` the answers become part of the page and can no longer be edited.
 */
export async function fillFields(input: Uint8Array, values: Record<string, string | boolean>, flatten: boolean): Promise<{ bytes: Uint8Array; failed: string[] }> {
  const doc = await PDFDocument.load(input, { updateMetadata: false });
  const form = doc.getForm();
  const failed: string[] = [];
  for (const [name, v] of Object.entries(values)) {
    try {
      const f = form.getField(name);
      if (f instanceof PDFTextField) f.setText(String(v) || undefined);
      else if (f instanceof PDFCheckBox) { if (v) f.check(); else f.uncheck(); }
      else if (f instanceof PDFDropdown || f instanceof PDFRadioGroup || f instanceof PDFOptionList) { if (v) f.select(String(v)); else if (f instanceof PDFDropdown || f instanceof PDFOptionList) f.clear(); }
    } catch { failed.push(name); }
  }
  if (flatten) { try { form.flatten(); } catch { failed.push('(could not flatten the form)'); } }
  return { bytes: await doc.save(), failed };
}
