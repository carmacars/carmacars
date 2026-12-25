// Copies text, also where the clipboard API is missing or refused (a page opened inside another app, an older phone): the
// text is then copied from a field nobody sees. True when it was copied.
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* the older way below */ }
  const f = document.createElement('textarea');
  f.value = text; f.readOnly = true; f.style.position = 'fixed'; f.style.opacity = '0';
  document.body.append(f); f.select();
  try { return document.execCommand('copy'); } catch { return false; } finally { f.remove(); }
}
