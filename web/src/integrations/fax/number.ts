/** A phone number as the provider wants it: +1 and ten digits for a North American number, else + and the digits. */
export function faxNumber(raw: string): string | null {
  const d = String(raw ?? '').replace(/[^0-9+]/g, '');
  const digits = d.replace(/\D/g, '');
  const n = d.startsWith('+') ? `+${digits}` : digits.length === 10 ? `+1${digits}` : digits.length === 11 && digits.startsWith('1') ? `+${digits}` : null;
  return n && /^\+[1-9][0-9]{7,14}$/.test(n) ? n : null;
}
