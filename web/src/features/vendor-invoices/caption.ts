// REQ-1018 (6520): the amounts in a WhatsApp caption ("214.50 hst 24.68 DJXR901 brakes") or in the text read from the invoice
// photo. The first amount is the total paid (HST included); "hst" or "tax" before an amount names the HST. Amounts need their
// cents, so a plate, a year or a VIN is never read as money. Pure: the bot and its unit test share it.
export interface Amounts { amount_cents: number | null; hst_cents: number }

const MONEY = /(hst|gst|tax)?\s*[:=]?\s*\$?\s*(\d{1,3}(?:,\d{3})+|\d{1,6})[.,](\d{2})(?!\d)/gi;
const cents = (whole: string, frac: string) => Number(whole.replace(/,/g, '')) * 100 + Number(frac);

/** The caption a person typed: the total and the HST. */
export function captionAmounts(caption: string): Amounts {
  let total: number | null = null, hst = 0;
  for (const m of caption.matchAll(MONEY)) {
    const v = cents(m[2]!, m[3]!);
    if (m[1]) hst = v; else if (total === null) total = v;
  }
  if (total === null || hst >= total) return { amount_cents: null, hst_cents: 0 };
  return { amount_cents: total - hst, hst_cents: hst };
}

/** The text read from the invoice: the largest TOTAL line (not a subtotal) and the HST line. */
export function readAmounts(text: string): Amounts {
  let total: number | null = null, hst = 0;
  for (const line of text.split(/\r?\n/)) {
    const m = /(\d{1,3}(?:,\d{3})+|\d{1,6})[.,](\d{2})(?!\d)\s*$/.exec(line.trim());
    if (!m) continue;
    const v = cents(m[1]!, m[2]!);
    if (/\b(hst|gst|tax)\b/i.test(line) && !/total/i.test(line)) hst = Math.max(hst, v);
    else if (/\btotal\b/i.test(line) && !/sub\s*-?\s*total/i.test(line)) total = Math.max(total ?? 0, v);
  }
  if (total === null || hst >= total) return { amount_cents: null, hst_cents: 0 };
  return { amount_cents: total - hst, hst_cents: hst };
}
