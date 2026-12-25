// CarmaCars: red, black and white, from the website's own tokens (web/src/styles/tokens.css, as values in
// web/src/features/design/tokens.ts; REQ-844). One place for every colour, size and space in the app.
import { BUTTON, COLOR as C, FONT_SIZE as FS, LINE_HEIGHT as LH, MOTION_MS, RADIUS as R, SPACE as S, TYPE as T } from './shared.ts';

export const color = {
  red: C['red-600'], redPressed: C['red-700'], redOnInk: C['red-400'], redSoft: C['red-50'], redLine: C['red-100'],
  black: C.black, ink: C['grey-950'], body: C['grey-800'], muted: C['grey-600'], quiet: C['grey-400'], line: C['grey-200'], track: C['grey-100'], field: C['grey-50'], white: C.white,
  ok: C['ui-ok'], okSoft: C['ui-ok-bg'], okStrong: C['ui-ok-strong'], okOnInk: C['ui-ok-on-ink'],
  warn: C['ui-warn'], warnSoft: C['ui-warn-bg'], warnLine: C['ui-warn-line'], warnOnInk: C['ui-warn-on-ink'],
  // a signed-in screen is an iOS grouped list (REQ-998): its grey ground, grey words, hairline and row arrow; and the dim behind a sheet
  grouped: '#F2F2F7', groupedText: '#6E6E73', groupedLine: '#C6C6C8', groupedMark: '#C4C4C7', scrim: 'rgba(0,0,0,0.4)'
} as const;
export const space = { xs: S[1], sm: S[2], md: S[3], lg: S[4], xl: S[5], xxl: S[6], xxxl: S[7] } as const;
export const radius = { sm: R['r-2'], md: R['ui-r-tile'], lg: R['ui-r-card'], badge: R['r-1'], pill: R['r-pill'] } as const;
/** The site's faces (loaded in app/_layout.tsx from assets/fonts, made from web/src/fonts). */
export const font = { display: 'inter-display-700', displayHeavy: 'inter-display-800', displaySemi: 'inter-display-600', text: 'inter-400', medium: 'inter-500', semi: 'inter-600', mono: 'Courier' } as const;
/** The site's type sizes by name (hero, d1 to d4, lead, body, sm, xs, 2xs), for a text no type style fits (REQ-328). */
export const textSize = FS;
const lh = (size: number, k: number) => Math.round(size * k);
/** A site type class (tokens TYPE, core.css .d-hero to .d4, .eyebrow, .lead) as a phone text style: the display face at
 *  the class's weight, its size at 375 px, line height and letter spacing in points. */
const DISPLAY = { 600: font.displaySemi, 700: font.display, 800: font.displayHeavy } as const;
const TEXT = { 400: font.text, 500: font.medium, 600: font.semi } as const;
const cls = (k: keyof typeof T, face: 'display' | 'text' = 'display') => {
  const t = T[k]; const size = FS[t.size];
  return { fontFamily: face === 'display' ? DISPLAY[t.weight as 600 | 700] : TEXT[t.weight as 400 | 600], fontSize: size, lineHeight: lh(size, t.lh), letterSpacing: Math.round(t.ls * size * 100) / 100 };
};
export const type = {
  hero: { ...cls('d-hero'), color: color.ink },
  h1: { ...cls('d2'), color: color.ink },
  d1: { ...cls('d1'), color: color.ink },
  h2: { ...cls('d3'), color: color.ink },
  h3: { ...cls('d4'), color: color.ink },
  lead: { ...cls('lead', 'text'), color: color.body },
  body: { fontFamily: font.text, fontSize: FS.body, lineHeight: lh(FS.body, LH.body), color: color.body },
  small: { fontFamily: font.text, fontSize: FS.sm, lineHeight: lh(FS.sm, LH.body), color: color.muted },
  label: { fontFamily: font.semi, fontSize: FS.xs, lineHeight: lh(FS.xs, LH.body), color: color.ink },
  eyebrow: { ...cls('eyebrow', 'text'), textTransform: 'uppercase' as const, color: color.redOnInk },
  button: { fontFamily: font.semi, fontSize: FS.body, lineHeight: 20 }
} as const;
/** Every move 300 ms or less, like the site; with Reduce Motion on in the phone's settings nothing moves (src/ui/kit.tsx). */
export const motion = { fast: MOTION_MS[1], base: MOTION_MS[2], slow: MOTION_MS[4], rise: 8 } as const;
/** The site's card shadow (--shadow-1) as the phone draws it. */
export const shadow = { shadowColor: C.black, shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2 } as const;
/** The smallest touch target (Apple: 44 pt, Android: 48 dp). */
export const TOUCH = 48;

/** REQ-1039: the site's button, from the shared tokens (web/src/features/design/tokens.ts BUTTON), with colours resolved. */
export const btn = {
  ...BUTTON,
  pressed: { primary: C[BUTTON.pressed.primary], dark: C[BUTTON.pressed.dark], light: C[BUTTON.pressed.light], ghost: C[BUTTON.pressed.ghost] },
  disabled: { bg: C[BUTTON.disabled.bg], fg: C[BUTTON.disabled.fg] }
} as const;
