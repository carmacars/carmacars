// The design tokens of web/src/styles/tokens.css as values, for the native app (apps/carmacars-native/src/theme.ts).
// One design: the colours, corners, spaces and shadows are the website's. The type sizes are the CSS clamp() values at a
// 375 px phone. apps/carmacars-native/scripts/check-app.mjs fails when a colour or corner here differs from tokens.css.
// Pure: no imports.

/** Same names as the CSS custom properties, without the leading dashes. */
export const COLOR = {
  'red-700': '#A30C14', 'red-600': '#D0111B', 'red-400': '#FF4D52', 'red-100': '#FAD4D6', 'red-50': '#FDEEEE',
  black: '#000000', 'grey-950': '#111111', 'grey-900': '#1A1A1A', 'grey-800': '#2B2B2B', 'grey-700': '#474747', 'grey-600': '#5E5E5E',
  'grey-500': '#7A7A7A', 'grey-400': '#A3A3A3', 'grey-300': '#C9C9C9', 'grey-200': '#E2E2E2', 'grey-100': '#F0F0F0', 'grey-50': '#F7F7F7', white: '#FFFFFF',
  'ui-ok': '#1F7A3A', 'ui-ok-on-ink': '#5BD08A', 'ui-warn-on-ink': '#F5B94A', 'ui-ok-bg': '#EEF6F0', 'ui-ok-strong': '#1F5F31',
  'ui-warn': '#7A4B00', 'ui-warn-bg': '#FFF4D6', 'ui-warn-line': '#A86B00'
} as const;

/** Corners in px (--r-1, --r-2, --r-3, --ui-r-tile, --ui-r-card, --r-pill). */
export const RADIUS = { 'r-1': 4, 'r-2': 6, 'r-3': 16, 'ui-r-tile': 12, 'ui-r-card': 16, 'r-pill': 999 } as const;

/** --s-1 to --s-10 in px. */
export const SPACE = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 24, 6: 32, 7: 48, 8: 64, 9: 96, 10: 128 } as const;

/** Font sizes in px at 375 px wide, and the line heights (--lh-*). */
export const FONT_SIZE = { hero: 38, d1: 36, d2: 28, d3: 22, d4: 18, lead: 17, body: 16, sm: 14, xs: 13, '2xs': 12 } as const;
export const LINE_HEIGHT = { display: 1.04, tight: 1.15, body: 1.55 } as const;

/** The font files the site serves (web/src/fonts), by family and weight. */
export const FONTS = { display: { 600: 'inter-display-600', 700: 'inter-display-700', 800: 'inter-display-800' }, text: { 400: 'inter-400', 500: 'inter-500', 600: 'inter-600' } } as const;

/** --t-1 to --t-4 in ms: every move 300 ms or less. */
export const MOTION_MS = { 1: 120, 2: 220, 3: 280, 4: 300 } as const;

/** --header-h in px. */
export const HEADER_H = 60;

/** REQ-853: the page frame (tokens.css --maxw, --gutter = clamp(1.25rem, 0.6rem + 2.8vw, 3rem)) and the two widths most of
 *  the site's layouts change at (min-width 48rem and 64rem): an iPad upright, an iPad on its side or a spanned dual screen. */
export const LAYOUT = { maxw: 1360, tablet: 768, wide: 1024 } as const;
export const gutterAt = (width: number) => Math.min(48, Math.max(20, 9.6 + 0.028 * width));

/** REQ-1039 (Abbas Dec 12: "make sure the app follows the design kit from the site with buttons"): the site's .btn
 *  (core.css buttons, motion.css press and ripple, motion-kit.css ledge) as numbers at a phone, where (pointer: coarse)
 *  makes a small button 44 px. Colours are COLOR names. check-app.mjs reads core.css and motion.css against these. */
export const BUTTON = {
  height: { sm: 44, md: 48, lg: 56 },
  padX: { sm: 14.4, md: 21.6, lg: 28 },
  fontSize: { sm: 14, md: 16, lg: 17 },
  border: 1.5,
  ledge: 3,
  pressScale: 0.97,
  ripple: { ms: 300, opacity: 0.22, scale: 36 },
  pressed: { primary: 'red-700', dark: 'grey-800', light: 'grey-200', ghost: 'grey-100' },
  disabled: { bg: 'grey-200', fg: 'grey-600' }
} as const;

/** REQ-1039: the site's type classes (core.css "type"): size (FONT_SIZE key), weight, line height and letter spacing in
 *  em. check-app.mjs reads core.css against these; apps/carmacars-native/src/theme.ts builds the app's type from them. */
export const TYPE = {
  'd-hero': { size: 'hero', weight: 700, lh: 1, ls: -0.034 },
  d1: { size: 'd1', weight: 700, lh: 1.03, ls: -0.03 },
  d2: { size: 'd2', weight: 700, lh: 1.08, ls: -0.025 },
  d3: { size: 'd3', weight: 600, lh: 1.15, ls: -0.018 },
  d4: { size: 'd4', weight: 600, lh: 1.25, ls: -0.012 },
  eyebrow: { size: '2xs', weight: 600, lh: 1.2, ls: 0.14 },
  lead: { size: 'lead', weight: 400, lh: 1.45, ls: 0 }
} as const;

/** REQ-1039: the car card's drive-off (car-card.css car-drive-x, -y, -squat): 450 ms (REQ-1032); at 18% the car has rolled back 3%
 *  (the load before it pulls), then it leaves 122% of the photo's width toward its nose, lifting 2.5% on a slight arc while
 *  the body squats and settles. check-app.mjs reads car-card.css against these. */
export const CAR_DRIVE = { ms: 450, at: 0.18, back: 0.03, out: 1.22, dip: 0.004, lift: 0.025, squat: [-0.5, 1.4, 0.6] } as const;

/** REQ-1039 (Abbas Dec 12: "Website has way better loading screen and animations than app. They should be the same"):
 *  the site's loader (components/loader/BrandLoader.tsx LOADER_CSS: the mark's pulse and ring, the shimmer), its launch
 *  screen (core.css .launch, launch-turn) and the page's arrival (motion.css page-enter). The app draws the same from
 *  these; apps/carmacars-native/scripts/check-app.mjs fails when the site's CSS and these differ. */
export const LOADER = { size: { sm: 18, md: 32, lg: 56 }, pulseMs: 1400, pulse: [0.92, 1], pulseOpacity: [0.82, 1], ring: [0.85, 1.25], ringOpacity: 0.5,
  shimmerMs: 1300, base: 'grey-200', shine: 0.72, darkBase: 'grey-900', darkShine: 0.08, barHeight: 3 } as const;
export const LAUNCH = { turnMs: 300, delayMs: 120, fromDeg: -70, fromScale: 0.7, outAtMs: 850, endMs: 1150, fadeMs: 300, mark: 72 } as const;
export const PAGE_ENTER = { ms: 300, rise: 10 } as const;
