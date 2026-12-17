// REQ-588: the sizes of ONE photo. A size counts only when its file is that photo's own (the photo's path without its
// extension, then "-<width>"), so a stale size left from an earlier image can never show another picture in a thumbnail
// or card. The original joins the list at its own width; one entry per width, smallest first. Pure (photo-sizes.test.ts).
export function photoSrcSetWith(p: { path: string; width?: number | null; variants?: ReadonlyArray<{ width: number; path: string }> | null }, url: (path: string) => string): string | undefined {
  const stem = p.path.replace(/\.[a-z0-9]+$/i, '');
  const own = (p.variants ?? []).filter((v) => v?.path && v.width > 0 && v.path.startsWith(`${stem}-`));
  if (!own.length) return undefined;
  const all = [...own, ...(p.width ? [{ width: p.width, path: p.path }] : [])];
  return [...new Map(all.map((v) => [v.width, v])).values()].sort((a, b) => a.width - b.width).map((v) => `${url(v.path)} ${v.width}w`).join(', ');
}
