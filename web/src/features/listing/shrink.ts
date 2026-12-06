// REQ-367 (5813): the storage key of a shrunk original: the same name as a .webp (the first shrink), with -s2 for the shrink
// after 90 days, so the new file never overwrites the file it was made from. Pure: unit tested in shrink.test.ts.
export function shrunkKey(path: string, level: 1 | 2): string {
  const base = path.replace(/(-s2)?\.[A-Za-z0-9]{2,5}$/, '');
  return `${base}${level === 2 ? '-s2' : ''}.webp`;
}
