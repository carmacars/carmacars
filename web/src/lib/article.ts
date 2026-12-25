/** "an Acura", "a Honda", "an SUV", "a 2022 Audi A4": the article a word takes when read aloud. Pure, for every page. */
export function an(w: string): 'a' | 'an' {
  if (/^(8|11|18)\b|^8\d/.test(w)) return 'an';
  if (/^(?!RAM\b)[A-Z]{2,3}\b/.test(w)) return /^[AEFHILMNORSX]/.test(w) ? 'an' : 'a';
  if (/^(uni|use|usu|uber|one|euro)/i.test(w)) return 'a';
  if (/^(hour|honest|heir)/i.test(w)) return 'an';
  return /^[aeiou]/i.test(w) ? 'an' : 'a';
}
export const withArticle = (w: string) => `${an(w)} ${w}`;
