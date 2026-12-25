// REQ-1319: each page carries its styles once. With `experimental.inlineCss` Next.js writes every stylesheet into a <style>
// in the head and again, twice, as text in the React payload (self.__next_f), about 400 KB of a 900 KB page. React never
// reads those copies on a page whose <style data-href> is there: it finds the element by its data-href and keeps it. So a
// copy already sent in a <style> of the same page is replaced in the payload by one space. A copy whose <style> was not sent
// first (an error page drawn by the browser, a late section) stays as it is, and so does anything that is not the same text.
// Pages reached by a link are not touched: their payload names the stylesheet files.
// Off: INLINE_CSS_ONCE=0 (scripts/vps-server.mjs, scripts/serve.mjs). No imports: Node loads this file as it is.

const STYLE = '<style';
const PUSH = '<script>self.__next_f.push([1,"';
const PUSH_END = '"])';
/** React writes a text as its own row (`id:T<bytes in hex>,<text>`, no end mark) from 1,024 bytes up. */
const MIN = 1024;
const ESCAPES: Record<string, string> = { '&': '\\u0026', '>': '\\u003e', '<': '\\u003c', '\u2028': '\\u2028', '\u2029': '\\u2029' };
/** a text as Next.js writes it inside the payload's script */
const escaped = (s: string) => JSON.stringify(s).slice(1, -1).replace(/[&><\u2028\u2029]/g, (c) => ESCAPES[c]!);

/** Where a text of `bytes` UTF-8 bytes that starts at `i` ends in the escaped text, or -1 when it goes on past the end. */
function endOf(s: string, i: number, bytes: number): number {
  let n = 0;
  while (n < bytes) {
    if (i >= s.length) return -1;
    let c = s.charCodeAt(i);
    if (c !== 92) i += 1;
    else if (s[i + 1] === 'u') { c = parseInt(s.slice(i + 2, i + 6), 16); i += 6; } else i += 2;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c >= 0xd800 && c < 0xe000 ? 2 : 3;
  }
  return n === bytes ? i : -1;
}

/** A rewriter for a page that arrives in pieces: `push` returns what can be sent now, `end` the rest. */
export function cssOnce(on = true): { push(text: string): string; end(): string } {
  if (!on) return { push: (t) => t, end: () => '' };
  let carry = '', out = '';
  const sheets: string[] = [];
  /** a payload script that ends with a text's size, the text being in the next script; what follows waits in `after` */
  let held: { text: string; at: number; bytes: number } | null = null, after = '';
  const send = (s: string) => { if (held) after += s; else out += s; };
  const known = (s: string, i: number, bytes: number) => {
    if (bytes < MIN || !sheets.some((e) => e.includes(s.slice(i, i + 64)))) return -1;
    const end = endOf(s, i, bytes);
    if (end < 0) return -1;
    const body = s.slice(i, end);
    return sheets.some((e) => e.includes(body)) ? end : -1;
  };
  const script = (text: string) => `${PUSH}${text}${PUSH_END}</script>`;
  const release = () => { if (held) { out += script(held.text) + after; held = null; after = ''; } };

  function payload(text: string) {
    if (held) {
      const end = known(text, 0, held.bytes);
      if (end >= 0) { held.text = `${held.text.slice(0, held.at)}:T1, `; text = text.slice(end); }
      release();
      if (!text) return;
    }
    if (!sheets.length) { send(script(text)); return; }
    let kept = '', from = 0;
    const row = /:T([0-9a-f]{3,6}),/g;
    for (let m = row.exec(text); m; m = row.exec(text)) {
      const bytes = parseInt(m[1]!, 16);
      if (row.lastIndex === text.length && bytes >= MIN) { held = { text: kept + text.slice(from), at: kept.length + m.index - from, bytes }; return; }
      const end = known(text, row.lastIndex, bytes);
      if (end < 0) continue;
      kept += `${text.slice(from, m.index)}:T1, `;
      from = row.lastIndex = end;
    }
    send(script(kept + text.slice(from)));
  }

  return {
    push(piece) {
      const s = carry + piece;
      let i = 0, style = -2, push = -2;
      const hold = () => { carry = s.slice(i); const o = out; out = ''; return o; };
      for (;;) {
        if (style !== -1 && style < i) style = s.indexOf(STYLE, i);
        if (push !== -1 && push < i) push = s.indexOf(PUSH, i);
        const at = style < 0 ? push : push < 0 ? style : Math.min(style, push);
        if (at < 0) break;
        send(s.slice(i, at)); i = at;
        if (at === style) {
          const gt = s.indexOf('>', i);
          if (gt < 0) return hold();
          if (!s.slice(i, gt).includes(' data-precedence="next"')) { send(s.slice(i, gt + 1)); i = gt + 1; continue; }
          const end = s.indexOf('</style>', gt);
          if (end < 0) return hold();
          sheets.push(escaped(s.slice(gt + 1, end)));
          send(s.slice(i, end)); i = end;
        } else {
          const end = s.indexOf('</script>', i);
          if (end < 0) return hold();
          if (s.endsWith(PUSH_END, end)) payload(s.slice(i + PUSH.length, end - PUSH_END.length)); else send(s.slice(i, end + 9));
          i = end + 9;
        }
      }
      // the start of a tag this looks for, cut by the end of the piece
      const lt = s.lastIndexOf('<');
      const cut = lt >= i && (STYLE.startsWith(s.slice(lt)) || PUSH.startsWith(s.slice(lt))) ? lt : s.length;
      send(s.slice(i, cut)); i = cut;
      return hold();
    },
    end() { release(); const o = out + carry; out = carry = ''; return o; }
  };
}
