/** A sentence that ends in a time ("7:37 a.m.") already has its full stop. */
export const sentence = (t: string): string => (t.endsWith('.') ? t : `${t}.`);
