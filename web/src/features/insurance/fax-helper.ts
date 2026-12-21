// REQ-694 (Dec 4, the owner: "Just link the free fax site with the copy and paste fields"): the fields of a hand-sent fax.
// The sender is Blind Spot, never CarmaCars (nothing sent to an insurer names it).
export const FAX_SENDER = 'Blind Spot Car Rental';
export const FREE_FAX_SITE = { name: 'FaxZero', url: 'https://faxzero.com/' };

export function faxCover(p: { kind: 'invoice' | 'estimate'; invoiceNumber: string; version: number; claim: string | null }): string {
  return `${FAX_SENDER}: ${p.kind === 'estimate' ? 'estimate' : 'invoice'} ${p.invoiceNumber}, version ${p.version}${p.claim ? `, claim ${p.claim}` : ''}. Please see the attached PDF.`;
}
