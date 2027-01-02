import type { CssRule } from './css.gen';

// REQ-998 (the owner, Dec 12: "still a very ugly design and layout"): the app's own look over the website's CSS, one rule
// per page pattern, so every portal page reads as a native iOS app and not a ported web page. These rules come after
// the site's (css.ts) and win. Targets from the design critique: grouped grey background (#F2F2F7) with white 12 pt
// cards, no title in the page that repeats the title bar, calm stat tiles (24 pt numbers, red only when urgent), small
// grey section counts. Words and flows stay the site's; only the look changes.
const BG = '#F2F2F7', INK = '#000000', GREY = '#6E6E73', QUIET = '#8E8E93', RED = '#D0111B', WHITE = '#FFFFFF';
const none = { display: 'none' };
const card = { backgroundColor: WHITE, borderRadius: 16, borderWidth: 0, paddingTop: 16, paddingRight: 16, paddingBottom: 16, paddingLeft: 16, marginBottom: 16 };
// (a border colour of its own takes the site's border with it, also one kept as written, css.ts RAW_OF)
const plain = { ...card, borderColor: 'transparent', $grid: true };
/** a "more" that opens on a tap: one white row */
const fold = { ...card, paddingTop: 4, paddingBottom: 4, paddingLeft: 14, paddingRight: 14, borderTopWidth: 0, borderColor: 'transparent' };
const zero = { paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 0 };
/** Hints the renderer draws (render.tsx): the red corner glow of a black panel, and the brand's red gradient panel. */
export const GLOW = 'app:glow', RED_PANEL = 'app:red';
const SOFT = '#B8B8BD';
const dark = { backgroundColor: INK, borderRadius: 16, borderWidth: 0, overflow: 'hidden', paddingTop: 20, paddingRight: 16, paddingBottom: 16, paddingLeft: 16, marginBottom: 16, $gradient: GLOW };
const glass = { backgroundColor: 'rgba(255,255,255,0.10)', borderRadius: 12, borderWidth: 0, paddingTop: 10, paddingRight: 12, paddingBottom: 10, paddingLeft: 12, rowGap: 2, columnGap: 2 };

/** The rules for a window this wide (css.ts): a phone gets two stat tiles a row, an iPad four. */
export const appSkin = (w: number): CssRule[] => [
  // the grouped background of every portal page
  [['.adm'], { backgroundColor: BG }, {}],
  [['.adm__main'], { backgroundColor: BG }, {}],
  // one space between the parts of every portal's page (a staff page had 24, and a card's own 16 on top)
  [['.va', '.adm__main'], { rowGap: 16, columnGap: 16 }, {}], [['.va-home'], { rowGap: 16, columnGap: 16 }, {}], [['.pu-home'], { rowGap: 16, columnGap: 16 }, {}],
  // REQ-1323: on a wide iPad the site keeps a column for its menu; the app has taken the menu out, and the page itself
  // stood in that 240 pt column. One column, always
  [['.adm', '.adm__frame'], { $cols: 1, $tracks: null }, {}], [['.adm__frame'], { $cols: 1, $tracks: null }, {}],
  // REQ-1116: a renter, owner or investor page's "Signed in as" line and menu (Account, Rewards, Guide me, Sign out) are
  // the app's Account tab: drawn here they stood as loose rows over the page (Messages)
  [['.pt__hello'], none, {}],
  // the title bar already names the page: the page's own title and its purpose line go
  [['.adm-today__title'], none, {}], [['.adm-today__lead'], none, {}],
  [['.bk-head__title'], none, {}], [['.bk-head__lead'], none, {}],
  // (a record's name stays: the bar says "Renter", "Lead" or "Vehicle", and the page is about one of them)
  [['.adm-head', 'h1'], none, {}], [['.adm-head--record', 'h1'], { display: 'flex', marginBottom: 4 }, { fontSize: 24 }], [['.adm-head__purpose'], none, {}],
  // the Visitors tabs keep each name on one line ("Live now" broke in two), and a board of figures stands off what follows it
  [['.vs-tab'], { flexGrow: 1, flexShrink: 0, flexBasis: 'auto', paddingLeft: 8, paddingRight: 8 }, { $nowrap: true }],
  // a booking's facts two a row: in three the car's name stood one word per line
  [['.adm-bsum__facts'], { $cols: 2, $tracks: null }, {}],
  [['.va-figs'], { marginBottom: 16 }, {}], [['.adm-tiles'], { marginBottom: 16 }, {}],
  // REQ-1322 (the owner, Dec 24: "a lot of stuff that still looks like it's buggy and has text overlapping"): the picture
  // round of every portal page. A page's head stacks on a phone: its actions under its words, no line under it
  [['.adm-head'], { ...(w < 768 ? { flexDirection: 'column', alignItems: 'stretch', flexWrap: 'nowrap' } : {}), rowGap: 8, marginBottom: 12, borderBottomWidth: 0, paddingBottom: 0 }, {}],
  [['.lf'], { marginBottom: 12, rowGap: 12 }, {}], [['.lf__search'], { marginTop: 0, marginBottom: 0 }, {}], [['.lf__chips'], { marginTop: 0, marginBottom: 0 }, {}],
  [['.ui-head'], { marginBottom: 12, borderBottomWidth: 0, paddingBottom: 0 }, {}],
  [['.bk-head'], { marginBottom: 12 }, {}], [['.bk-tabs'], { width: '100%', maxWidth: 440 }, {}],
  [['.ui-head__lead'], none, {}],
  // words for a keyboard, and the raw match pattern of a fix
  [['.va-keys'], none, {}], [['.va-kbdhint'], none, {}], [['.sh2__sig'], none, {}],
  // the small line under a name is a line of its own
  [['.adm-sub'], { $block: true, marginTop: 2 }, { color: GREY, fontSize: 13 }],
  // tables are cards of their own on the grey page, never a box around boxes
  [['.adm-scroll'], { backgroundColor: 'transparent', borderColor: 'transparent', borderWidth: 0, borderRadius: 0, marginBottom: 16 }, {}],
  [['.adm-sortbar'], { justifyContent: 'flex-start', marginTop: 0, marginBottom: 0 }, {}],
  [['.adm-tile'], { justifyContent: 'flex-start', paddingTop: 12, paddingRight: 12, paddingBottom: 12, paddingLeft: 12 }, {}],
  [['.rv', '.adm-tiles'], {}, { color: WHITE }],
  [['.rv', '.adm-list', 'li'], { borderRadius: 0 }, {}],
  [['.adm-bsum'], { marginBottom: 16, borderWidth: 0, borderColor: 'transparent', borderRadius: 12 }, {}],
  // the accident card is a page to read here, not the printed card: its own height, words at reading size, room in its boxes
  [['.ic-sheets'], { alignItems: 'stretch', rowGap: 12 }, {}],
  [['.ic-sheet'], { width: '100%', paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 0, rowGap: 12, alignItems: 'stretch', backgroundColor: 'transparent' }, {}],
  [['.ic-card'], { width: '100%', height: 'auto', overflow: 'visible', borderWidth: 1, borderColor: '#E5E5EA', paddingTop: 16, paddingRight: 16, paddingBottom: 16, paddingLeft: 16, borderRadius: 12 }, { fontSize: 15, lineHeight: 21 }],
  [['.ic-crop'], none, {}], [['.ic-head'], { flexWrap: 'wrap', paddingBottom: 8, marginBottom: 12 }, {}],
  [['.ic-body'], { $cols: 1, $tracks: null, flexGrow: 0, flexBasis: 'auto', rowGap: 16, columnGap: 0 }, {}], [['.ic-body--3'], { $cols: 1, $tracks: null }, {}],
  [['.ic-body', 'h2'], { marginBottom: 8 }, { fontSize: 17, lineHeight: 22 }],
  [['.ic-report'], { columnGap: 12, marginTop: 12 }, { fontSize: 13, lineHeight: 18 }],
  [['.ic-show', 'li'], { paddingLeft: 10 }, {}], [['.ic-show', 'ul'], { rowGap: 12 }, {}],
  [['.ic-slip'], { paddingTop: 12, paddingRight: 12, paddingBottom: 12, paddingLeft: 12, borderRadius: 8 }, {}],
  [['.adm-next'], { marginBottom: 16 }, {}],
  [['.pt-note'], { marginBottom: 16 }, {}],
  [['.pay-methods'], { columnGap: 28 }, {}],
  [['.vs-tabs'], { borderRadius: 16 }, {}],
  // maintenance: each car a card, the counts as white pills
  [['.mt-car'], plain, {}],
  [['.mt-tally'], { marginBottom: 12 }, {}],
  [['.mt-tally__a'], { backgroundColor: WHITE, borderColor: 'transparent', borderWidth: 0, borderRadius: 999 }, { color: INK }],
  [['.pt-empty'], { ...plain, $grid: false, $flex: true, flexDirection: 'column', alignItems: 'center', paddingTop: 24, paddingBottom: 24 }, {}],
  // a plain list of links and notes: its items stand apart
  [['.lt-list'], { rowGap: 10 }, {}],
  [['.ow-rows'], { borderWidth: 0, borderColor: 'transparent', borderRadius: 12, overflow: 'hidden', marginBottom: 16 }, {}],
  // the social calendar: its month between the arrows, its notes as a white card
  [['.rw-cal__nav'], { columnGap: 8, rowGap: 8, marginBottom: 8 }, {}],
  // (the month takes the room between Previous and Next, so Next stays on their line with larger text)
  [['.rw-cal__month'], { $flex: true, justifyContent: 'center', flexGrow: 1, flexShrink: 1, flexBasis: 116 }, { fontSize: 15, fontFamily: 'inter-600', letterSpacing: 0, textAlign: 'center' }],
  [['.rw-cal__notes'], { backgroundColor: WHITE, borderWidth: 0, borderColor: 'transparent', marginTop: 12, marginBottom: 16 }, { color: GREY }],
  [['.im-pill'], { alignSelf: 'flex-start' }, {}],
  [['.pu-legend', 'i.is-dash'], { backgroundColor: QUIET }, {}],
  [['.gd-fig--phone'], { width: 264 }, {}],
  // a guide's pins and frames sit on the picture; its step strip reads down, the number over the step
  [['.gd-pin'], { position: 'absolute', borderRadius: 999 }, {}], [['.gd-hl'], { position: 'absolute' }, {}],
  [['.gd-flow', 'li'], { $cols: 1, $tracks: null, rowGap: 2 }, {}], [['.gd-flow', 'em'], {}, { fontStyle: 'normal', color: GREY }],
  [['.app-title', '.small'], {}, { fontFamily: 'inter-400' }], [['.app-title', 'small'], {}, { fontFamily: 'inter-400' }],
  [['.adm-pill'], { alignSelf: 'flex-start' }, {}], [['.app-value', '.adm-pill'], { alignSelf: 'flex-end' }, {}],
  // a past booking to add photos to: its number, car and times at the left, its photo count at the right (they stood in the middle)
  [['.op-row'], { $grid: false, $cols: 0, $tracks: null, $flex: true, flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', columnGap: 12, rowGap: 6, borderWidth: 0, borderColor: 'transparent', borderRadius: 16 }, {}],
  [['.op-row', '.op-plate.is-none'], none, {}], [['.op-row__main'], { flexGrow: 1, flexShrink: 1, flexBasis: 0 }, {}],
  [['.op-row__count'], { alignItems: 'flex-end', flexShrink: 0 }, { fontSize: 17, textAlign: 'right' }],
  [['.bk-row__no'], {}, { textDecorationLine: 'none' }],
  [['.ow-meta'], { alignItems: 'center', marginBottom: 8 }, {}],
  [['.va-find'], { alignItems: 'stretch' }, {}],
  [['.ac-sections', 'li'], { borderColor: '#E5E5EA', borderRadius: 12 }, {}],
  [['.mp-fields', 'dd'], { alignItems: 'flex-start' }, {}],
  [['.gd-head', '.gd-title'], {}, { fontSize: 26, $lh: 1.15 }],
  // the driver's pages: the grouped grey page and white cards of the other portals. Red stays where something is owed
  [['.fd'], { backgroundColor: BG, minHeight: 0 }, {}],
  [['.fd--in-staff', '.fd__frame'], zero, {}],
  // a driver's pages on an iPad: a comfortable column in the middle, not a phone's width at the left
  ...(w >= 768 ? [[['.fd__frame'], { width: '100%', maxWidth: 760, alignSelf: 'center' }, {}] as CssRule] : []),
  [['.fd-card'], plain, {}], [['.fp-shiftcard'], plain, {}], [['.sp-min'], { ...plain, borderWidth: 1.5, borderColor: RED }, {}],
  [['.fd-empty'], { ...plain, paddingTop: 24, paddingBottom: 24 }, {}],
  [['.fp-shiftcard.is-offer'], { borderWidth: 1.5, borderColor: RED }, {}],
  [['.fp-paystep'], { ...plain, borderWidth: 1.5, borderColor: RED }, {}],
  [['.fp-paystep.is-done'], { borderWidth: 0, borderColor: 'transparent' }, {}], [['.sp-min.is-met'], { borderWidth: 0, borderColor: 'transparent' }, {}],
  // two choices of one view: the phone's own switch, as every other screen's
  ...(['.fd-days', '.sp-tabs'].flatMap((k) => [
    [[k], { backgroundColor: '#E5E5EA', borderWidth: 0, borderColor: 'transparent', borderRadius: 12, paddingTop: 3, paddingRight: 3, paddingBottom: 3, paddingLeft: 3 }, {}],
    [[k, 'a'], { minHeight: 40, borderRadius: 9 }, { fontSize: 15, color: '#6E6E73' }],
    [[k, 'a.[aria-current=page]'], { backgroundColor: WHITE }, { color: INK }]
  ]) as CssRule[]),
  [['.sp-day'], { minHeight: 132, backgroundColor: WHITE, borderWidth: 1.5, borderColor: 'transparent', borderRadius: 12 }, {}],
  [['.sp-day.is-today'], { borderColor: INK }, {}],
  [['.sp-weeks', 'a'], { $block: true, backgroundColor: '#E5E5EA', borderWidth: 0, borderColor: 'transparent' }, { color: INK }],
  [['.sp-weeks', 'a.[aria-current]'], { backgroundColor: INK }, { color: WHITE }],
  [['.fd-empty__ico'], { alignSelf: 'center' }, {}],
  // REQ-1039: the deck's slides on a phone grow with their words (a slide body of flex-basis 0 collapsed and its footer
  // and title ran over each other, Admin > Investor deck preview)
  [['.dk-slide'], { overflow: 'visible' }, {}],
  [['.dk-slide__in'], { minHeight: 0, aspectRatio: undefined, overflow: 'visible' }, {}],
  [['.dk-body'], { flexGrow: 0, flexBasis: 'auto' }, {}],
  [['.dk-title--hero'], {}, { fontSize: 34, $lh: 1.1 }],
  // REQ-1116 (the owner Dec 12 20:51Z: the app must look like the website for each portal): the To do hero is the site's black
  // panel with the red corner glow (as every portal hero, .pu-hero below); its title stays off (the title bar names it), the
  // site's white-on-black Overview button reads again on it
  [['.adm-today'], { ...dark }, { color: WHITE }],
  [['.adm-today__day'], { marginBottom: 8 }, { color: SOFT, fontSize: 15, fontFamily: 'inter-500' }],
  [['.adm-today__actions'], { $flex: true, flexDirection: 'row', flexWrap: 'wrap', rowGap: 8, columnGap: 8, marginTop: 4, marginBottom: 8 }, { color: WHITE }],
  // stat tiles: two calm white tiles a row
  [['.adm-board'], { ...zero, $grid: true, $cols: w >= 768 ? 4 : 2, $tracks: null, rowGap: 8, columnGap: 8, backgroundColor: 'transparent', borderRadius: 0, borderWidth: 0, overflow: 'visible', marginTop: 8 }, {}],
  [['.adm-board', 'li'], { backgroundColor: 'transparent' }, {}],
  [['.adm-board__tile'], { backgroundColor: WHITE, borderRadius: 12, borderWidth: 0, paddingTop: 12, paddingRight: 12, paddingBottom: 12, paddingLeft: 12, rowGap: 2, columnGap: 2, minHeight: 0, justifyContent: 'flex-start' }, { color: INK }],
  [['.adm-board__icon'], none, {}],
  [['.adm-board__top'], { $flex: true, flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'flex-start', marginBottom: 2 }, { textAlign: 'left' }],
  [['.adm-board__label'], {}, { color: GREY, fontSize: 13, fontFamily: 'inter-500' }],
  [['.adm-board__count'], {}, { color: INK, fontSize: 24, fontFamily: 'inter-display-700', $lh: 1.15 }],
  [['.adm-board__note'], {}, { color: GREY, fontSize: 13 }],
  [['.adm-board__tile.is-zero', '.adm-board__count'], {}, { color: QUIET }],
  [['.adm-board__tile.is-urgent', '.adm-board__count'], {}, { color: RED }],
  [['.adm-board__tile.is-urgent', '.adm-board__note'], {}, { color: RED }],
  // a search field sends on the keyboard's Search key: no separate Search button beside it
  [['.adm-search', '.btn'], none, {}], [['.va-find', '.btn'], none, {}],
  // (the hidden title's empty place beside the actions pushed them in by a gap, or to the right)
  [['.bk-head__top'], { justifyContent: 'flex-start', rowGap: 0, columnGap: 0 }, {}], [['.ui-head__top'], { justifyContent: 'flex-start', rowGap: 0, columnGap: 0 }, {}],
  // REQ-1116: a site notice (.alert) is a grid whose first column is its ::before icon; the app draws no pseudo element, so
  // its words and its list stood side by side, a word a line (Admin > Field jobs): one column here
  [['.alert'], { $cols: 1, $tracks: null, borderRadius: 12, marginBottom: 16 }, {}],
  // cards and sections: white, rounded, no borders
  [['.pt-card'], card, {}], [['.adm-card'], card, {}],
  // a card opened inside its own row (src/ui/screen/c/features/phone/Only.tsx): the row is the card already
  [['.px-fold'], { ...zero, backgroundColor: 'transparent', borderWidth: 0, borderRadius: 0, marginBottom: 0 }, {}],
  [['.adm-card--warn'], { borderTopWidth: 0, borderLeftWidth: 0 }, {}], [['.pt-card--next'], { borderTopWidth: 0 }, {}],
  [['.pt-card__head'], { marginBottom: 8 }, {}],
  [['.d4'], {}, { fontSize: 20, fontFamily: 'inter-display-700', color: INK }],
  [['.pt-more'], fold, {}], [['.todo__clear'], fold, {}],
  // (the Needs you panel holds raised cards of its own, src/ui/clients/todo/areas.tsx: no card round them)
  [['.fj-board'], { $grid: true, rowGap: 14, columnGap: 14 }, {}],
  [['.adm-needs'], { ...zero, backgroundColor: 'transparent', borderWidth: 0 }, {}],
  [['.adm-needs__count'], { backgroundColor: 'transparent', borderWidth: 0 }, { color: GREY, fontSize: 15 }],
  // a To do line's urgency: a small grey word over the title, red when it is now (no black badge on every line)
  [['.gd-when'], { backgroundColor: 'transparent', borderWidth: 0, paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 0, marginBottom: 2 }, { color: GREY, fontSize: 12, fontFamily: 'inter-600', textTransform: 'uppercase', letterSpacing: 0.5 }],
  [['.gd-item--p1', '.gd-when'], {}, { color: RED }],
  [['.pt-kicker'], {}, { color: GREY, fontSize: 13, textTransform: 'none', letterSpacing: 0 }], [['.pt-kicker', 'a'], {}, { color: GREY }],
  // REQ-998, Dec 12 (the owner: "make sure every single type of portal is fixed up ... Most important ones are renter and
  // sales staff"): the portal hero every staff, owner and investor home shares (components/portal-ui): no black slab and
  // no title that repeats the title bar; the date line, the stats as calm white tiles, the actions as a row
  // Dec 12 02:00Z (the owner: "Don't make everything a grey and white background, that makes it look unfinished, gradients
  // and black are ok in some places"): the hero is a black panel with the red corner glow, white words, its stats as
  // glass tiles; the rows below it stay white on grey
  [['.pu-hero'], { ...dark, $grid: true, rowGap: 12, columnGap: 12 }, { color: WHITE }],
  [['.pu-hero__kicker'], { $flex: false, marginBottom: 2 }, { color: SOFT, fontSize: 13, fontFamily: 'inter-600', textTransform: 'none', letterSpacing: 0 }],
  [['.pu-hero__title'], none, {}],
  [['.pu-hero__lead'], {}, { color: SOFT, fontSize: 15 }],
  [['.pu-hero__stats'], { ...zero, $grid: true, $cols: w >= 768 ? 4 : 3, $tracks: null, rowGap: 8, columnGap: 8, borderWidth: 0, backgroundColor: 'transparent' }, {}],
  [['.pu-stat'], glass, { color: WHITE }],
  [['.pu-hero', '.pu-stat__label'], {}, { color: SOFT, fontSize: 12, fontFamily: 'inter-500', textTransform: 'none', letterSpacing: 0 }],
  [['.pu-hero', '.pu-stat__value'], {}, { color: WHITE, fontSize: 24, fontFamily: 'inter-display-700', $lh: 1.15 }],
  [['.pu-hero', '.pu-stat__sub'], {}, { color: SOFT, fontSize: 12 }],
  [['.pu-hero__actions'], { $flex: true, flexDirection: 'row', flexWrap: 'wrap', rowGap: 8, columnGap: 8 }, {}],
  [['.pu-hero__media'], { ...zero, backgroundColor: 'transparent', borderWidth: 0 }, { color: WHITE }],
  [['.va-hero-ring'], { ...glass, columnGap: 16, rowGap: 8, alignItems: 'center' }, { color: WHITE }],
  [['.va-hero-ring__text'], {}, { color: WHITE }],
  [['.pu-hero', '.pu-ring__label', 'small'], {}, { color: SOFT }],
  [['.va-hero-ring__more'], {}, { color: WHITE, textDecorationLine: 'none', fontFamily: 'inter-600' }],
  // "Next up": the one red panel of the page (brand gradient), white words, white actions (place.ts useOnDark)
  [['.va-next'], { ...card, $grid: false, $tracks: null, $cols: 0, backgroundColor: RED, $flex: true, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 12, overflow: 'hidden', $gradient: RED_PANEL }, { color: WHITE }],
  [['.va-next__icon'], { backgroundColor: WHITE, $grid: false, $flex: true, alignItems: 'center', justifyContent: 'center' }, { color: RED }],
  [['.va-next--clear', '.va-next__icon'], { backgroundColor: WHITE }, { color: RED }],
  [['.va-next__body'], { flexShrink: 1, flexGrow: 1, flexBasis: 0 }, {}],
  [['.va-next__actions'], { width: '100%' }, {}],
  [['.va-next--clear', '.va-next__kicker'], {}, { color: 'rgba(255,255,255,0.8)' }],
  [['.va-next__flag'], {}, { color: WHITE }],
  [['.va-next__kicker'], {}, { color: 'rgba(255,255,255,0.8)', fontSize: 13, fontFamily: 'inter-600', textTransform: 'none', letterSpacing: 0 }],
  [['.va-next__title'], {}, { color: WHITE, fontSize: 17, fontFamily: 'inter-600' }],
  [['.va-next__meta'], {}, { color: 'rgba(255,255,255,0.8)', fontSize: 13 }],
  // a staff home's sections and its lanes: a grey heading, then two white tiles a row (four on an iPad)
  [['.va-section'], { ...zero, backgroundColor: 'transparent', borderWidth: 0, marginBottom: 16 }, {}],
  [['.va-section__title'], {}, { color: INK, fontSize: 20, fontFamily: 'inter-display-700' }],
  [['.va-section__note'], none, {}],
  // (a tile's link and foot bring their own padding: with the tile's too, "messages" broke in larger text)
  [['.va-lanes'], { ...zero, $grid: true, $cols: w >= 768 ? 4 : 2, $tracks: null, rowGap: 8, columnGap: 8, backgroundColor: 'transparent', borderWidth: 0 }, {}],
  [['.va-lane'], { backgroundColor: WHITE, borderRadius: 12, borderWidth: 0, paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 0, minHeight: 0 }, { color: INK }],
  [['.va-lane__top'], {}, { color: INK, fontSize: 24, fontFamily: 'inter-display-700', $lh: 1.15 }],
  [['.va-lane__icon'], { $grid: false, $flex: true, alignItems: 'center', justifyContent: 'center' }, {}],
  [['.va-lane--h0', '.va-lane__top'], {}, { color: QUIET }],
  [['.va-lane__label'], {}, { color: INK, fontSize: 15, fontFamily: 'inter-600' }],
  [['.va-lane__verb'], {}, { color: GREY, fontSize: 13 }],
  [['.va-lane__foot'], {}, { color: GREY, fontSize: 12 }],
];
