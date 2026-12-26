/** A booking's number or a phone number never breaks at its hyphen ("S-" over "00011"): a word joiner, which shows
 *  nothing, follows it. Drawn words only: links, copies and what is sent keep the plain hyphen. */
export const keep = (t: string): string => (t.includes('-') ? t.replace(/\b(S|CC|PR|CLM|LC|BR)-(?=\d)/g, '$1-\u2060').replace(/\b(\d{3})-(\d{3})-(\d{4})\b/g, '$1-\u2060$2-\u2060$3') : t);
