import { ROLE_LABEL } from '../access/roles.ts';

// Words for what the database stores as codes, for the pages people read (REQ-1323): one place, every portal.

/** Text kept in the database for the people who build the site, as a person reads it: no migration or request number,
 *  and a setting's or a document's code as words ("alert_complaint_words" is "alert complaint words"). */
export function plain(s: unknown): string {
  if (typeof s !== 'string') return '';
  return s
    .replace(/^(?:\d{4}|r\d{2}\w*)(?:, \d{4})*(?: \((?:REQ-\d+|\d{4})\))?(?: and r\d{2} \(\d{4}\))?: (\S)/, (_, c: string) => c.toUpperCase())
    .replace(/^REQ-\d+(?:(?:,| and|, and) REQ-\d+)*: (\S)/, (_, c: string) => c.toUpperCase())
    .replace(/ \(release \d+[^)]*\)/gi, '')
    .replace(/ \((?:REQ-\d+|\d{4})(?:, (?:REQ-\d+|\d{4}))*\)/g, '')
    .replace(/[,;] REQ-\d+(?=[,;)])/g, '').replace(/ for REQ-\d+/g, '').replace(/REQ-\d+: /g, '')
    .replace(/\bapp\.([a-z][a-z0-9_]*)(?:\(\))?/g, (_, c: string) => c.replace(/_/g, ' '))
    // an email's timing: the setting's value when it is given, else no number
    .replace(/\b[a-z0-9]+(?:_[a-z0-9]+)*_days \((\d+)\) days/g, '$1 days').replace(/^[a-z0-9]+(?:_[a-z0-9]+)*_days (after|before) /, 'Some days $1 ')
    .replace(/(^|[\s("'])([a-z][a-z0-9]*(?:_[a-z0-9]+)+)(?=$|[\s)"',.;:])(?!\.\S)/g, (_, a: string, c: string) => a + c.replace(/_/g, ' '));
}

/** "Last figure 3:16 p.m." already ends with a stop: a sentence never gets a second one. */
export const stop = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

/** A code of one or two words as a label: "co_registrant" is "Co registrant". */
export const sentence = (s: unknown): string => { const w = typeof s === 'string' ? s.replace(/_/g, ' ').trim() : ''; return w.charAt(0).toUpperCase() + w.slice(1); };

/** A staff function or a queue: "cs" is "Customer service". */
export const fnWord = (code: unknown): string => ROLE_LABEL[code as keyof typeof ROLE_LABEL] ?? sentence(code);

export const AGE_BAND: Record<string, string> = { '18_to_20': '18 to 20', '21_to_25': '21 to 25', '26_plus': '26 and over' };

/** Who an email rule is for: "staff_va_cs" is "Staff, customer service". */
export function audienceWord(a: unknown): string {
  if (!a) return 'Anyone';
  const m = /^staff_(?:va_)?(\w+)$/.exec(String(a));
  return m ? `Staff, ${fnWord(m[1]).toLowerCase()}` : sentence(a);
}

/** "2026-12" as "Dec 2026". */
export const monthWord = (m: unknown): string => (typeof m === 'string' && /^\d{4}-\d{2}/.test(m)
  ? new Date(`${m.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString('en-CA', { month: 'short', year: 'numeric', timeZone: 'UTC' }).replace('.', '') : '');
