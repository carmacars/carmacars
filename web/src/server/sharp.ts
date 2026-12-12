// One loader for sharp, the company server's image library. It is an optional install (a test box has none), so it is loaded at
// run time and a missing library is null: callers keep the original file. Used by photo-shrink, the cutout route and partner-crm.
export type Sharp = typeof import('sharp').default;
let sharpMod: Sharp | null | undefined;
export async function loadSharp(): Promise<Sharp | null> {
  if (sharpMod !== undefined) return sharpMod;
  try { const name = 'sharp'; sharpMod = ((await import(/* webpackIgnore: true */ name)) as { default: Sharp }).default; } catch { sharpMod = null; }
  return sharpMod;
}
