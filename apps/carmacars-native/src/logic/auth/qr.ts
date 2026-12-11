// The QR code Supabase Auth returns for an authenticator app, as SVG text the phone can draw. It comes as a data URL
// ("data:image/svg+xml;utf-8,<svg...>", or base64). Anything else: null. No imports.
export function qrSvg(dataUrl: string): string | null {
  const m = /^data:image\/svg\+xml([^,]*),(.*)$/is.exec(dataUrl.trim());
  if (!m) return null;
  let body = m[2]!;
  try { body = /;base64$/i.test(m[1]!) ? atob(body) : /%3C/i.test(body) ? decodeURIComponent(body) : body; } catch { return null; }
  return /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(body) ? body : null;
}
