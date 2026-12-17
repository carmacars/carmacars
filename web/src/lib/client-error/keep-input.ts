// REQ-721 (Dec 4): a tab opened before a deploy reloads by itself when the new build no longer has its server action or
// script (recover.ts, chunk-guard.ts). What the person had typed is kept for that reload: the fields are saved in this
// tab's sessionStorage just before it, and put back into the empty fields of the same page when it has loaded, with a short
// notice. Never a password, a card, a code, a licence, a date of birth or a file; never kept longer than 10 minutes.
// No imports: the helpers are pure so Node tests them with stand-in fields.

export const INPUTS_KEY = 'cc-kept-inputs';
export const KEEP_MS = 10 * 60_000;
const SKIP_TYPE = /^(password|file|hidden|submit|button|reset|image)$/i;
const SKIP_NAME = /pass|card|cvc|cvv|otp|code|licen[cs]e|ssn|\bsin\b|birth|dob|token|secret|iban|account|routing|transit/i;
const SKIP_AUTOCOMPLETE = /cc-|one-time-code|current-password|new-password|bday/i;
export interface Field { tagName?: string; type?: string; name?: string; id?: string; value?: string; checked?: boolean; disabled?: boolean; readOnly?: boolean; autocomplete?: string }
export interface KeptField { k: string; v: string; c?: boolean }
export interface Kept { path: string; at: number; fields: KeptField[] }

/** The key of a field on its page: its name (with the value for a radio) or its id, else null (not kept). */
export function fieldKey(f: Field): string | null {
  const t = (f.type ?? '').toLowerCase();
  const base = f.name || f.id;
  if (!base || SKIP_TYPE.test(t) || f.disabled || SKIP_NAME.test(base) || SKIP_AUTOCOMPLETE.test(f.autocomplete ?? '')) return null;
  return t === 'radio' ? `${base}=${f.value ?? ''}` : base;
}

/** What to keep from these fields: those the person changed (a typed value, a ticked box), at most 40, short ones. */
export function snapshot(fields: Iterable<Field>, path: string, now: number): Kept | null {
  const out: KeptField[] = [];
  for (const f of fields) {
    const k = fieldKey(f);
    if (!k) continue;
    const t = (f.type ?? '').toLowerCase();
    if (t === 'checkbox' || t === 'radio') { if (f.checked) out.push({ k, v: '', c: true }); continue; }
    const v = String(f.value ?? '');
    if (v && v.length <= 4000 && !f.readOnly) out.push({ k, v });
    if (out.length >= 40) break;
  }
  return out.length ? { path, at: now, fields: out } : null;
}

/** The kept values to put back: same page, not older than KEEP_MS; only into fields that are empty (or unticked) now. */
export function toRestore(kept: Kept | null, fields: Iterable<Field & { _el?: unknown }>, path: string, now: number): Array<{ el: unknown; v: string; c: boolean }> {
  if (!kept || kept.path !== path || now - kept.at > KEEP_MS || now < kept.at) return [];
  const by = new Map(kept.fields.map((x) => [x.k, x]));
  const out: Array<{ el: unknown; v: string; c: boolean }> = [];
  for (const f of fields) {
    const k = fieldKey(f);
    const x = k ? by.get(k) : undefined;
    if (!x) continue;
    const t = (f.type ?? '').toLowerCase();
    if (t === 'checkbox' || t === 'radio') { if (x.c && !f.checked) out.push({ el: f._el ?? f, v: '', c: true }); continue; }
    if (!f.value && !f.readOnly) out.push({ el: f._el ?? f, v: x.v, c: false });
  }
  return out;
}

const els = () => Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select'));

/** In the browser: keep what is typed on this page (called just before a reload for a new build). */
export function keepInputs(): void {
  try {
    const k = snapshot(els().map((e) => ({ tagName: e.tagName, type: (e as HTMLInputElement).type, name: e.name, id: e.id, value: e.value, checked: (e as HTMLInputElement).checked,
      disabled: e.disabled, readOnly: (e as HTMLInputElement).readOnly, autocomplete: e.autocomplete })), window.location.pathname, Date.now());
    if (k) window.sessionStorage.setItem(INPUTS_KEY, JSON.stringify(k)); else window.sessionStorage.removeItem(INPUTS_KEY);
  } catch { /* private mode: nothing kept */ }
}

/** In the browser, after the page has loaded: put the kept values back and say so; the copy is removed. Returns how many. */
export function restoreInputs(notice: (m: string) => void): number {
  let kept: Kept | null = null;
  try { kept = JSON.parse(window.sessionStorage.getItem(INPUTS_KEY) ?? 'null') as Kept | null; window.sessionStorage.removeItem(INPUTS_KEY); } catch { return 0; }
  const list = els();
  const jobs = toRestore(kept, list.map((e) => ({ tagName: e.tagName, type: (e as HTMLInputElement).type, name: e.name, id: e.id, value: e.value, checked: (e as HTMLInputElement).checked,
    disabled: e.disabled, readOnly: (e as HTMLInputElement).readOnly, autocomplete: e.autocomplete, _el: e })), window.location.pathname, Date.now());
  for (const j of jobs) {
    const e = j.el as HTMLInputElement;
    if (j.c) { e.click(); continue; }
    // React controlled fields: the native setter, then the events its handlers listen to
    const proto = e instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : e instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(e, j.v);
    e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
  }
  if (jobs.length) notice('The site was just updated. This page reloaded and kept what you typed.');
  return jobs.length;
}
