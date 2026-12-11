// The registry form on the phone (REQ-844): the website's own filler (web/src/features/official-forms/fill.ts) fills the
// publisher's blank PDF with the values on record, on the phone as in the browser (never on the server), then the file
// opens in the phone's preview (Quick Look on iPhone), where it is printed, shared or saved.
import { getRandomValues } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { fillPdf, type Spec } from '../../../../web/src/features/official-forms/fill.ts';
import { installPdfShims } from './pdf-shim';

const fromB64 = (b64: string) => { const s = atob(b64); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };

export async function fillOfficial(t: { b64: string }, f: { field_values: Record<string, string | null>; field_map: Record<string, Spec | string> }, name: string):
  Promise<{ ok: true; xfaOnly: boolean } | { ok: false; text: string }> {
  try {
    installPdfShims((a) => getRandomValues(a));
    const out = await fillPdf(fromB64(t.b64), f.field_values, f.field_map);
    const file = new File(Paths.cache, name);
    if (file.exists) file.delete();
    file.create();
    file.write(out.bytes);
    await file.preview();
    return { ok: true, xfaOnly: out.xfaOnly };
  } catch (e) {
    return { ok: false, text: e instanceof Error && e.message ? e.message : 'The form could not be made.' };
  }
}
