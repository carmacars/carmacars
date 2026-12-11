// The search page kit's pictures as data (REQ-844): the line icons (24 px box, stroke 1.7) and the paint colours of the
// swatches. One copy for the website (src/features/seo/kit/icons.tsx and seo/viz/Viz.tsx draw them as SVG) and the app
// (apps/carmacars-native/src/ui/pages draws them with react-native-svg). No imports.

/** A shape of an icon: a path, a circle (cx, cy, r) or a rounded rectangle (x, y, width, height, rx). */
export type IconShape = readonly ['p', string] | readonly ['c', number, number, number] | readonly ['r', number, number, number, number, number];
export const ICON_SHAPES = {
  pin: [['p', 'M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.800 12 21 12 21z'], ['c', 12, 9.5, 2.5]],
  power: [['p', 'M12 3v8'], ['p', 'M6.3 6.8a8 8 0 1 0 11.4 0']],
  lock: [['r', 5, 10.5, 14, 9.5, 2], ['p', 'M8 10.500V7.500a4 4 0 0 1 8 0v3']],
  bell: [['p', 'M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 2h-15z'], ['p', 'M10 20.500a2 2 0 0 0 4 0']],
  route: [['c', 6, 18, 2], ['c', 18, 6, 2], ['p', 'M8 18h6.500a3.500 3.500 0 0 0 0-7h-5a3.500 3.500 0 0 1 0-7H16']],
  receipt: [['p', 'M6 3h12v18l-3-2-3 2-3-2-3 2z'], ['p', 'M9 8h6M9 12h6']],
  wrench: [['p', 'M14.500 6.500a4 4 0 0 0 5 5L10 21a2.100 2.100 0 0 1-3-3l9.500-9.500a4 4 0 0 0-2-2z']],
  key: [['c', 8, 15, 4], ['p', 'M11 12l8.500-8.500M16 6.500l2.500 2.500']],
  wheel: [['c', 12, 12, 8.5], ['c', 12, 12, 2], ['p', 'M12 14v6.500M10.200 11.200L4 9.200M13.800 11.200L20 9.200']],
  sparkle: [['p', 'M12 3l1.800 5.200L19 10l-5.200 1.800L12 17l-1.800-5.200L5 10l5.200-1.800z'], ['p', 'M18.500 16l.700 2 2 .700-2 .700-.700 2-.700-2-2-.700 2-.700z']],
  truck: [['p', 'M3 7h10.500v9.500H3zM13.500 10.500h4l3 3v3h-7z'], ['c', 7.5, 17.5, 1.8], ['c', 16.5, 17.5, 1.8]],
  plane: [['p', 'M10 13.500L3.500 15v-2l6.500-4V5a2 2 0 0 1 4 0v4l6.500 4v2L14 13.500V18l2 1.500V21l-4-1-4 1v-1.500L10 18z']],
  shield: [['p', 'M12 3l7.500 3v5.500c0 4.700-3.200 8-7.500 9.500-4.300-1.500-7.500-4.800-7.500-9.500V6z'], ['p', 'M9 12l2.200 2.200L15.200 10']],
  users: [['c', 9, 8.5, 3], ['p', 'M3.500 19.500a5.500 5.500 0 0 1 11 0'], ['c', 17, 9.5, 2.3], ['p', 'M16 14.200a4.500 4.500 0 0 1 5 4.800']],
  calendar: [['r', 4, 5.5, 16, 14.5, 2], ['p', 'M4 10h16M8.500 3.500v4M15.500 3.500v4']],
  plug: [['p', 'M9 3.500v5M15 3.500v5'], ['p', 'M6.500 8.500h11V12a5.500 5.500 0 0 1-11 0z'], ['p', 'M12 17.500v3.500']],
  flower: [['c', 12, 9, 2.2], ['p', 'M12 6.800V4.500a2.300 2.300 0 0 1 4 1.600L14.200 8M14.200 10l1.800 1.900a2.300 2.300 0 0 1-4 1.600V11.200M12 13.500a2.300 2.300 0 0 1-4-1.600L9.800 10M9.800 8L8 6.100a2.300 2.300 0 0 1 4-1.600'], ['p', 'M12 13.500V21M12 18c-1.500 0-3-.800-3.500-2.500M12 16.500c1.500 0 3-.800 3.500-2.500']],
  seat: [['p', 'M8 4.500h6a2 2 0 0 1 2 2v6.500H8z'], ['p', 'M6 13h12v3.500a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z'], ['p', 'M9 18.500V21M15 18.500V21']],
  check: [['p', 'M5 12.500l4.500 4.500L19 7.500']],
  star: [['p', 'M12 3.500l2.600 5.300 5.900.900-4.300 4.100 1 5.800-5.200-2.700-5.200 2.700 1-5.800-4.300-4.100 5.900-.900z']],
  clock: [['c', 12, 12, 8.5], ['p', 'M12 7.500V12l3 2']],
  phone: [['p', 'M6.500 3.500h3l1.500 4-2 1.500a11 11 0 0 0 6 6l1.500-2 4 1.500v3a2 2 0 0 1-2 2A15.500 15.500 0 0 1 4.500 5.500a2 2 0 0 1 2-2z']],
  car: [['p', 'M4 16.500v-3l2-5.500a2 2 0 0 1 1.900-1.400h8.200A2 2 0 0 1 18 8l2 5.500v3'], ['p', 'M3.500 13.500h17v4h-17z'], ['c', 7.5, 17.5, 1.5], ['c', 16.5, 17.5, 1.5]],
  card: [['r', 3, 6, 18, 12.5, 2], ['p', 'M3 10.500h18M7 15h3.500']],
  fleet: [['r', 3, 4, 7.5, 6.5, 1.5], ['r', 13.5, 4, 7.5, 6.5, 1.5], ['r', 3, 13.5, 7.5, 6.5, 1.5], ['r', 13.5, 13.5, 7.5, 6.5, 1.5]],
  dollar: [['c', 12, 12, 8.5], ['p', 'M14.500 9.200c-.500-.900-1.400-1.400-2.500-1.400-1.500 0-2.600.800-2.600 2 0 2.900 5.300 1.400 5.300 4.300 0 1.200-1.200 2.100-2.700 2.100-1.200 0-2.200-.600-2.700-1.600M12 6v1.800M12 16.200V18']],
  arrow: [['p', 'M4 12h15M13.500 6.500L19 12l-5.500 5.500']],
  // REQ-678: the vehicle page sections
  gauge: [['p', 'M4.500 17a8 8 0 1 1 15 0'], ['p', 'M12 13l3.500-4'], ['c', 12, 13, 1.2]],
  fuel: [['p', 'M5 20.500V5a1.500 1.500 0 0 1 1.500-1.500h6A1.500 1.500 0 0 1 14 5v15.500M3.500 20.500h12M5 10h9'], ['p', 'M14 8.500h1.500a1.500 1.500 0 0 1 1.500 1.500v6a1.500 1.500 0 0 0 3 0V8l-2.500-2.500']],
  drop: [['p', 'M12 3.500s6 6.300 6 10.500a6 6 0 0 1-12 0c0-4.200 6-10.500 6-10.500z']],
  camera: [['p', 'M4 8h3.500L9 5.500h6L16.500 8H20v11H4z'], ['c', 12, 13.5, 3.2]],
  palette: [['p', 'M12 3.500a8.500 8.500 0 1 0 0 17c1.200 0 1.800-.800 1.800-1.700 0-1.400-1.300-1.600-1.300-2.800 0-1 .800-1.800 1.800-1.800H17a3.500 3.500 0 0 0 3.500-3.500c0-4-3.800-7.200-8.500-7.200z'], ['c', 8, 11, 1], ['c', 11, 7.5, 1], ['c', 15.5, 8.5, 1]],
  bag: [['r', 5, 7.5, 14, 12.5, 2], ['p', 'M9.500 7.500V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2.500M9 11v5.500M15 11v5.500']],
} as const satisfies Record<string, readonly IconShape[]>;
export type KitIcon = keyof typeof ICON_SHAPES;
/** The kit's icon names, for a value that arrives as text (a section's icon). */
export const isKitIcon = (s: string | undefined | null): s is KitIcon => !!s && s in ICON_SHAPES;

// a paint name to a colour to draw: the most specific word first; a name with no colour word gets a neutral chip
const PAINT: Array<[RegExp, string]> = [
  [/burgundy|maroon|wine|merlot/i, '#6d1a24'], [/navy|midnight blue|deep blue|abyss/i, '#1b2a4a'], [/sky|aqua|teal|turquoise|cyan|lagoon/i, '#3d9ab8'],
  [/white|pearl|ivory|snow|glacier|frost|alpine|chalk/i, '#f3f3f1'], [/black|ebony|onyx|obsidian|jet|raven/i, '#141414'],
  [/silver|platinum|steel|chrome|sterling|celestial/i, '#c3c6cb'], [/gr[ae]y|graphite|gunmetal|charcoal|magnetic|titanium|slate|ash|storm|cement/i, '#686d75'],
  [/red|ruby|crimson|scarlet|cherry|flame|rosso/i, '#b3121f'], [/blue|sapphire|cobalt|ocean|azure|indigo/i, '#1f4e9c'],
  [/green|emerald|olive|forest|army|moss|jade|lime/i, '#2f6b3f'], [/brown|bronze|copper|mocha|espresso|chestnut|cocoa|caramel/i, '#6b4a2f'],
  [/beige|sand|champagne|cream|tan|khaki|desert|dune|almond/i, '#d6c5a1'], [/gold/i, '#c9a23f'], [/orange|sunset|tangerine|amber/i, '#e0701e'],
  [/yellow/i, '#e3c622'], [/purple|violet|plum|lavender|amethyst/i, '#5b3a7a']
];
export const paintColour = (name: string) => PAINT.find(([re]) => re.test(name))?.[1] ?? null;
