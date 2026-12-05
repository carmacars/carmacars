// REQ-549: the CarmaCars contact card (a vCard). A person who saves it sees the CarmaCars logo on a red background and the
// name "CarmaCars.ca" on every text and call from the business number, on any phone. Carriers and apps do not let a sender set
// that picture on the recipient's phone; the contact card is the way that works everywhere (the text invites them to save it).
// The logo is the brand's red icon (public/brand/carma-icon-red-rounded.svg) as a small square PNG.

export const CONTACT_CARD_PATH = '/carmacars.vcf';
const PHOTO_PNG_BASE64 = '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';

/** vCard lines are folded at 75 characters: the next line starts with one space. */
function fold(line: string): string {
  const out: string[] = [];
  for (let i = 0; i < line.length; i += i === 0 ? 75 : 74) out.push((i === 0 ? '' : ' ') + line.slice(i, i + (i === 0 ? 75 : 74)));
  return out.join('\r\n');
}

/** The card for the business number (E.164), or null when the number is not set. */
export function contactCardVcf(phone: string | null | undefined, site = 'https://carmacars.ca'): string | null {
  const tel = (phone ?? '').replace(/[^0-9+]/g, '');
  if (!/^\+?[0-9]{10,15}$/.test(tel)) return null;
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', 'N:;CarmaCars.ca;;;', 'FN:CarmaCars.ca', 'ORG:CarmaCars.ca', `URL:${site}`,
    `TEL;TYPE=WORK,VOICE,MSG:${tel.startsWith('+') ? tel : `+${tel.length === 10 ? '1' : ''}${tel}`}`, `PHOTO;ENCODING=b;TYPE=PNG:${PHOTO_PNG_BASE64}`, 'END:VCARD'];
  return lines.map(fold).join('\r\n') + '\r\n';
}
