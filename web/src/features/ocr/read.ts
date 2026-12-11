import { ontarioCheck, ontarioFormat, type LicenceFields } from '../licence/aamva.ts';
import { vinsIn, type VinRead } from '../vin/vin-read.ts';
import { normalizePermit, permitScore } from '../vehicles/permit-read.ts';
import { findDate, moneyTokens } from '../tolls/parse.ts';
import { normalizeReceipt, type ReceiptCar } from '../expenses/receipt-read.ts';

// REQ-835: what plain code accepts from OCR text. Each reader returns a value only when its own check passes (a VIN's
// check digit, Ontario's licence number rule, a plate's shape); anything else is null and the caller asks the vision model.
// Pure, so the site and the unit tests share it (read.test.ts).

/** A VIN whose check digit adds up, from OCR text. A VIN that does not add up is never accepted here. */
export function vinFromOcr(text: string): VinRead | null {
  return vinsIn(text).find((v) => v.checkOk) ?? null;
}

/** An Ontario plate from OCR text: 4 letters and 3 digits (ABCD 123), or 3 letters and 3 or 4 digits (ABC 1234, ABC 123). Exactly
 *  one different candidate in the text, else null (two plates, or a sticker's text, are for the model or a person). */
export function plateFromOcr(text: string): string | null {
  const found = new Set<string>();
  for (const m of text.toUpperCase().matchAll(/\b([A-Z]{3,4})[\s-]?(\d{3,4})\b/g)) {
    const [l, d] = [m[1]!, m[2]!];
    if ((l.length === 4 && d.length === 3) || (l.length === 3 && (d.length === 3 || d.length === 4))) found.add(`${l}${d}`);
  }
  return found.size === 1 ? [...found][0]! : null;
}

const MONTHDAY = (y: string, m: string, d: string) => {
  const mm = Number(m), dd = Number(d);
  return mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31 ? `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : null;
};
const title = (s: string) => s.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_, a, b) => a + b.toUpperCase());

/** The front of an Ontario licence from OCR text. It counts only when Ontario's own number rule holds: the licence number is
 *  A1234-56789-01234, its letter is the family name's first letter and its last six digits are the date of birth. Those
 *  three agreeing is strong proof the text was read right. Returns the fields (names title-cased) or null. */
export function ontarioLicenceFromOcr(text: string): LicenceFields | null {
  const t = text.toUpperCase().replace(/[|]/g, '1');
  // OCR often reads the letter as a look-alike ($ for S, 5 for S, 0 for O, 8 for B, 1 for I): mapped here, and the letter must
  // still equal the family name's first letter (ontarioCheck below), so a wrong guess is refused
  const found = t.match(/[A-Z$5801]\s?\d{4}[\s-]?\d{5}[\s-]?\d{5}/)?.[0]?.replace(/\s/g, '');
  const num = ontarioFormat(found ? found.replace(/^[$5801]/, (c) => ({ $: 'S', 5: 'S', 0: 'O', 8: 'B', 1: 'I' } as Record<string, string>)[c]!) : null);
  if (!num) return null;
  const dates = [...t.matchAll(/\b(\d{4})[\s/.-](\d{2})[\s/.-](\d{2})\b/g)].map((m) => MONTHDAY(m[1]!, m[2]!, m[3]!)).filter((d): d is string => !!d);
  const dobDigits = num.replace(/-/g, '').slice(9);
  // the birth date: the date whose YYMMDD matches the number's tail (the month plus 50 on some cards)
  const dob = dates.find((d) => { const mm = Number(d.slice(5, 7)); return dobDigits === `${d.slice(2, 4)}${d.slice(5, 7)}${d.slice(8)}` || dobDigits === `${d.slice(2, 4)}${String(mm + 50).padStart(2, '0')}${d.slice(8)}`; });
  if (!dob) return null;
  // Ontario: two more dates (issued, expires), the licence expires on the birthday, and the expiry is after the issue date.
  // Anything else (one date, a misread year, a stray date) is for the model.
  const rest = [...new Set(dates.filter((d) => d !== dob))].sort();
  if (rest.length !== 2) return null;
  const [issued, expires] = [rest[0]!, rest[1]!];
  if (expires.slice(5) !== dob.slice(5)) return null;
  // the family name: the capital-letter line with a comma
  const names = t.split('\n').map((l) => l.trim()).filter((l) => /^[A-Z][A-Z' -]{1,40},?$/.test(l) && !/LICEN|ONTARIO|CLASS|EXPIR|ISSUE|BIRTH|HEIGHT|SEX|COND|CANADA|DRIVER|STREET|AVE|ROAD|DRIVE|BLVD|COURT|CRES|LANE/.test(l));
  // Ontario prints the family name first, with a comma ("SMITH,"); without a comma the first name line is taken
  const last = names.find((n) => n.endsWith(',')) ?? names[0];
  if (!last) return null;
  // exactly two name lines (family, given): a third line is an address or a label, so the model reads it
  if (names.length !== 2) return null;
  const first = names.find((n) => n !== last);
  if (!first) return null;
  const check = ontarioCheck(num, last, dob);
  if (!check.format || check.letter !== true || check.birth !== true) return null;
  const lastName = title(last.replace(/,$/, '').trim()), firstName = title(first.replace(/,$/, '').trim());
  return { first_name: firstName, last_name: lastName, full_name: `${firstName} ${lastName}`, date_of_birth: dob, licence_number: num, licence_class: t.match(/\bCLASS[:\s]+([A-Z]{1,2}\d?)\b/)?.[1] ?? null,
    issued_on: issued, expires_on: expires, issuer: 'ON', country: 'CAN', address: null };
}

// ---------------------------------------------------------------- permit and receipt: OCR text as the model's raw answer shape
// The same raw object the vision model answers with, so normalizePermit and normalizeReceipt check it the same way. The caller
// accepts it only when those checks pass strongly (see permitAccepted and receiptAccepted); otherwise the model reads the photo.

const afterLabel = (lines: string[], label: RegExp, take: RegExp): string | null => {
  for (let i = 0; i < lines.length; i++) {
    const m = label.exec(lines[i]!);
    if (!m) continue;
    const rest = lines[i]!.slice(m.index + m[0].length);
    const same = take.exec(rest) ?? take.exec(lines[i + 1] ?? '');
    if (same) return same[0];
  }
  return null;
};

/** The vehicle part of an Ontario permit, in the model's raw answer shape (null when there is no VIN with a good check digit). */
export function permitFromOcr(text: string): Record<string, unknown> | null {
  const vin = vinFromOcr(text);
  if (!vin) return null;
  const lines = text.toUpperCase().split('\n').map((l) => l.trim()).filter(Boolean);
  const plate = plateFromOcr(text);
  const word = /[A-Z0-9]{2,12}/;
  return {
    plate, vin: vin.vin, year: null,
    make: afterLabel(lines, /\bMAKE\b[^A-Z0-9]*(?:\/\s*MARQUE)?/, /[A-Z]{3,8}/),
    model: afterLabel(lines, /\bMODEL\b[^A-Z0-9]*(?:\/\s*MOD[EÈ]LE)?/, word),
    body: afterLabel(lines, /\bBODY\b[^A-Z0-9]*(?:\/\s*CARROSSERIE)?/, /[A-Z0-9]{2,5}/),
    colour: afterLabel(lines, /\bCOL(?:OUR|OR)\b[^A-Z0-9]*(?:\/\s*COULEUR)?/, /[A-Z]{2,4}/),
    permit_number: afterLabel(lines, /\b(?:PERMIT|VEHICLE PERMIT)\s*(?:NO|NUMBER|N[O°])\b[^A-Z0-9]*/, /[A-Z0-9-]{5,16}/),
    sticker_expiry: afterLabel(lines, /\b(?:EXP(?:IRY|IRATION)?|STICKER|VALID)\b[^0-9]*/, /\b\d{6}\b/),
    confidence: 70
  };
}

/** The permit OCR is used only when the VIN and the plate both pass and at least six of the nine fields read and checked. */
export function permitAccepted(raw: Record<string, unknown> | null, today: string): boolean {
  if (!raw) return false;
  const r = normalizePermit(raw, today);
  return r.checks.vin === 'ok' && r.checks.plate === 'ok' && permitScore(r).ok >= 6;
}

const MONEY_LINE = (lines: string[], label: RegExp, not?: RegExp): number | null => {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!label.test(lines[i]!) || (not && not.test(lines[i]!))) continue;
    const t = moneyTokens(lines[i]!);
    if (t.length) return t[t.length - 1]!.cents / 100;
  }
  return null;
};

/** A receipt in the model's raw answer shape: vendor (first line with letters), date, subtotal, tax, total. */
export function receiptFromOcr(text: string): Record<string, unknown> {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const total = MONEY_LINE(lines, /\b(total|amount due|balance due|grand total)\b/i, /sub\s?-?total/i);
  const tax = MONEY_LINE(lines, /\b(hst|gst|pst|tax)\b/i);
  const subtotal = MONEY_LINE(lines, /sub\s?-?total/i);
  let date: string | null = null;
  for (const l of lines) { const d = findDate(l, 'auto'); if (d && !d.ambiguous) { date = d.iso; break; } }
  const vendor = lines.find((l) => /[A-Za-z]{3,}/.test(l) && !/\d{3}[\s.-]\d{4}|^\W*(receipt|invoice|tel|phone)\b/i.test(l))?.slice(0, 60) ?? null;
  const what = /\b(litres?|unleaded|diesel|regular)\b/i.test(text) ? 'fuel' : /\b(oil|lube)\b/i.test(text) ? 'oil change' : /\b(car ?wash|wash)\b/i.test(text) ? 'car wash' : null;
  const plate = plateFromOcr(text);
  const vin = vinFromOcr(text)?.vin ?? null;
  return { vendor, date, subtotal, tax, total, what, plate, vin, confidence: 70 };
}

/** The receipt OCR is used only when the amounts add up (or the tax line is the only thing missing from a plain total) and a date was read. */
export function receiptAccepted(raw: Record<string, unknown>, ctx: { cars: ReceiptCar[]; categories: string[]; today: string }): boolean {
  const r = normalizeReceipt(raw, ctx);
  const bad = r.problems.some((p) => /add up|No amount|No date|ahead of today|more than the amount/.test(p));
  // subtotal, tax and total must all be read and add up to the cent: a misread line is never repaired by the others
  const n = (v: unknown) => (typeof v === 'number' ? v : NaN);
  const adds = Math.abs(n(raw.subtotal) + n(raw.tax) - n(raw.total)) < 0.005;
  return adds && raw.date != null && raw.vendor != null && !bad;
}
