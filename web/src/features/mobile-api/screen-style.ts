import { COLOR, RADIUS, SPACE } from '../design/tokens.ts';

// REQ-1322: the inline styles of a portal page the app draws (a bar's width, a chart's swatch, a pin's place). Only the
// properties below, only with a plain value (a length, a percentage, a colour, a keyword), and as one string
// ("width:40%;backgroundColor:#D0111B") the app reads in src/ui/screen/css.ts. Everything else stays on the web.
// Pure: relative imports only.
const REM = 16;
// the driver pages' own names (field.css :root, the light theme the app draws)
const TOKENS: Record<string, string> = { ...COLOR, 'fd-bg': COLOR.white, 'fd-ink': COLOR.black, 'fd-ink-2': COLOR['grey-700'], 'fd-surface': COLOR['grey-100'], 'fd-rule': COLOR.black, 'fd-hair': COLOR['grey-300'], 'fd-red': COLOR['red-600'], 'fd-slab': COLOR.black, 'fd-slab-rule': COLOR['grey-700'] };
const RADII: Record<string, number> = RADIUS;

/** A length in px or a percentage; null for anything else (calc, auto, vw). */
function size(raw: unknown): string | null {
  if (typeof raw === 'number') return Number.isFinite(raw) && Math.abs(raw) <= 2000 ? String(Math.round(raw * 100) / 100) : null;
  if (typeof raw !== 'string') return null;
  const v = raw.trim();
  const step = /^var\(--s-(\d+)(?:,[^)]*)?\)$/.exec(v);
  if (step) return size((SPACE as Record<string, number>)[step[1]!]);
  const round = /^var\(--((?:ui-)?r-[a-z0-9]+)\)$/.exec(v);
  if (round) return size(RADII[round[1]!]);
  const m = /^(-?\d{1,4}(?:\.\d+)?|-?\.\d+)(px|rem|em|%)?$/.exec(v);
  if (!m) return null;
  if (m[2] === '%') return `${Math.round(Number(m[1]) * 100) / 100}%`;
  if (!m[2] && Number(m[1]) !== 0) return null;
  return size(Number(m[1]) * (m[2] === 'rem' || m[2] === 'em' ? REM : 1));
}
/** A colour as the app writes it; null for a gradient, a picture or an unknown name. */
function colour(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim();
  const t = /^var\(--([a-z0-9-]+)(?:,.*)?\)$/.exec(v);
  if (t) return TOKENS[t[1]!] ?? null;
  if (/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) || /^rgba?\([\d\s.,/%]+\)$/.test(v)) return v;
  return { white: '#FFFFFF', black: '#000000', transparent: 'transparent' }[v] ?? null;
}
const words = (raw: unknown, ok: string[]) => (typeof raw === 'string' && ok.includes(raw) ? raw : null);
const SIZES = ['width', 'height', 'left', 'top', 'right', 'bottom', 'borderRadius', 'marginTop', 'marginRight', 'marginBottom'];

/** A style prop as the app's string; undefined when nothing in it is one the app draws. */
export function screenStyle(style: unknown): string | undefined {
  if (!style || typeof style !== 'object') return undefined;
  const out: string[] = [];
  const put = (k: string, v: string | null | undefined) => { if (v !== null && v !== undefined) out.push(`${k}:${v}`); };
  for (const [k, v] of Object.entries(style as Record<string, unknown>)) {
    if (/^--[a-z][a-z0-9-]{0,24}$/.test(k)) put(k, typeof v === 'number' || (typeof v === 'string' && /^-?\d{1,6}(\.\d+)?$/.test(v)) ? String(v) : colour(v) ?? size(v));
    else if (SIZES.includes(k)) put(k, size(v));
    else if (k === 'inset' && typeof v === 'string') { const [a, b = a, c = a, d = b] = v.trim().split(/\s+/); put('top', size(a)); put('right', size(b)); put('bottom', size(c)); put('left', size(d)); }
    else if (k === 'background' || k === 'backgroundColor') put('backgroundColor', colour(v));
    else if (k === 'position') put(k, words(v, ['absolute', 'relative']));
    else if (k === 'display' && typeof v === 'string') put(k, words(v.replace(/^inline-/, ''), ['none', 'block', 'flex', 'grid']));
    else if (k === 'flexWrap') put(k, words(v, ['wrap', 'nowrap']));
    else if (k === 'alignItems') put(k, words(v === 'end' ? 'flex-end' : v === 'start' ? 'flex-start' : v, ['center', 'flex-start', 'flex-end', 'stretch', 'baseline']));
    else if (k === 'justifyContent') put(k, words(v, ['center', 'flex-start', 'flex-end', 'space-between']));
    else if (k === 'gap') { const [a, b = a] = typeof v === 'string' ? v.trim().split(/\s+(?![^(]*\))/) : [v]; put('rowGap', size(a)); put('columnGap', size(b)); }
    else if (k === 'listStyle') put(k, words(v, ['none']));
    else if (k === 'flex' && typeof v === 'string') {
      const m = /^(\d) (\d) (\S+)$/.exec(v.trim()); const basis = m ? size(m[3]) : null;
      if (m && basis) { put('flexGrow', m[1]); put('flexShrink', m[2]); put('flexBasis', basis); }
    } else if (k === 'gridTemplateColumns' && typeof v === 'string') {
      // fixed columns and shares of the rest ("minmax(7rem, 11rem) 1fr"): a length takes its smallest width
      const cols = v.trim().split(/\s+(?![^(]*\))/).map((c) => { const mm = /^minmax\(\s*([^,]+),\s*(.+)\)$/.exec(c); return /fr$/.test(mm ? mm[2]! : c) ? 'fr' : size(mm ? mm[1] : c); });
      if (cols.length > 1 && cols.every((c) => c !== null && !c.endsWith('%'))) put('tracks', cols.join(','));
    }
  }
  return out.length ? out.join(';') : undefined;
}
