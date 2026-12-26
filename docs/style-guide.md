# CarmaCars portal style guide

Release 35, UX batch (November 9, 2026). Live: **/admin/style-guide** (every shared component, drawn by the same code the
portals use). The sheet: `web/src/styles/ui-kit.css`, imported last by every portal layout (admin, staff, field, renter,
owner, investor, partner) so it wins over the per-portal sheets. The guard: `web/tests/lint/ui-kit-rules.mjs` (part of `npm run lint`).

The owner: "make all the buttons on the portals ... have the same style, like the visitors tab", "theres a lot of very nice
styling stuff on the bookings page but it doesnt match the requests page. make sure design styling is coherent across every
portal and every page and every staff member."

## One owner, adaptive layouts (REQ-1234, Dec 2026)

One UI concern has one component. Before you add a component, look in `web/src/components`, `components/ui`, `components/portal-ui` and `features/admin/ui.tsx`; import it, or add the variant there as a prop. `npm run lint` (`web/tests/lint/component-rules.mjs`) fails a component name defined in a second file, and a fixed `width` or `min-width` of 320px or more without a `max-width`. Use `max-width`, `min()`, `clamp()`, `%` or a grid; a table that scrolls in its own box carries `adaptive-allow: reason`. The baseline (`component-rules.baseline.json`) only shrinks: merge a pair, then run `node tests/lint/component-rules.mjs --update`.

## Density (REQ-1036, Dec 12 2026)

The owner: "The fleet tracker page is just way too chaotic ... make sure that you never build stuff that's overly
informative anymore, and that you do a cleanup of all the portal pages that are overly informative and make it more
organized and easy to scroll through and easy to look through and easy to use."

Every work page (Admin, staff, field, owner, renter, investor, partner; web and app draw the same page) follows these:

1. **One job per view.** A page that does several jobs splits them into tabs (`Tabs` / `SegTabs`, each tab an address),
   never stacks them. Example: Fleet tracking is Cars, Alerts, Trips, Events, Setup.
2. **Status first, details on a tap.** A list row shows the name, the key status and at most one flag. Everything else
   (readings, history, renter details) opens on a tap, in a card, a drawer or the record's own page.
3. **At most 4 numbers** at the top (`Tiles`, KPI rows). More figures belong on Reports.
4. **One primary action per view** (red). The rest are ghost or quiet buttons, or sit in the row they act on.
5. **No explanations on work pages.** A page head has no purpose line, or one under 90 characters. No paragraph of fixed
   text over 200 characters. Empty states are one short sentence (80 characters at most). How a screen works goes in
   its guide chapter (Guide me), not on the screen. Field hints inside a form are allowed.
6. **Fold what most visits skip.** Settings, seen or closed items, history and setup tables go behind `More`
   (features/portal/Chrome) or `Disclosure` (components/portal-ui), closed by default.
7. **Say a thing once.** The same sentence never appears twice on a page.

The guard: `web/tests/lint/density-rules.mjs` (part of `npm run lint`) fails on a new breach of rules 3 and 5.
`density-rules.baseline.json` lists the breaches left from before the rule; it only shrinks (`--update`). A line with
`density-allow` and a reason is let through (legal text a person must read before signing).

## Where the patterns come from

| Pattern | From | Used for |
| --- | --- | --- |
| Pill buttons | Visitors (Today > Visitors) | Every `.btn`, in every portal |
| Segmented tabs: grey track, black pill with a red underline for the current tab | Visitors | `SegTabs`, and every existing tab bar (`.adm-tabs`, `.bk-tabs`, `.vs-tabs`, `.ph-tabs`, `.ptabs`) |
| Page head: display title, one lead line, actions right, tabs under | Bookings | `PageHeader`; `.adm-head` titles take the same type |
| White sections, 16px corners, hairline border, soft shadow | Bookings (Now) | `.pt-card` / `Card` everywhere |
| Filter chips: bordered pills, black when chosen | Bookings | `.adm-filters`, `.bn-chip` |
| Counts as round badges, status badges as words | Bookings, Admin | `.pt__count`, `Badge` |
| Empty states: dashed, quiet grey | Bookings | `.adm-empty`, `Table`'s empty |
| Checklists: a round mark, green when done, the hint when not | r35 UX | Ready for the rental, Prepare |

## Tokens

- Shape: `--r-pill` / `--ui-r-pill` 999px (buttons, tabs, chips, badges), `--ui-r-card` 16px (cards, sections),
  `--ui-r-tile` 12px (tables, tiles, empty states). Inputs keep `--r-2` (6px). Since Release 41 these tokens are in
  `web/src/styles/tokens.css`, read by the public site too; `--r-3` (panels, sheets, modals) is 16px.
- Colour: black for the firm thing, CarmaCars red (`--red-600`) for what needs someone and the one primary action, true
  greys (`--grey-100` tracks, `--grey-200` hairlines, `--grey-600` quiet text), `--ui-ok` green only beside a word.
- Type: the display face (`--font-display`) for page titles, section titles and big figures; the text face for the rest.
- Every colour pair passes WCAG AA; colour is never the only signal.

## Components

- **Buttons** (`.btn`, `.btn--primary`, `.btn--ghost`, `.btn--quiet`, `.btn--sm`, `.btn--lg`, `.btn--block`): one pill
  shape. One primary (red) action per screen; black for a firm action; ghost for secondary; quiet inside a line of text.
  No page gives a button its own background, border or corners (the guard fails the build).
- **Tabs** (`SegTabs` in `web/src/components/ui`): links, so each tab has an address; the count as a red badge.
- **Page head** (`PageHeader` in `web/src/components/ui`; admin pages: `PageHead`, same look): title, lead, actions, tabs.
- **Cards** (`Card` in `features/admin/ui`, `.pt-card`): a title (display face), an optional aside (a badge, a count, a link).
- **Drop-downs**: write a plain `<select>`; on the website `components/searchable-select.ts` makes every one with more
  than five choices searchable, so no page adds its own search box or list. `data-find` on an option adds words it is
  found by. In the app, the rows of a sheet of choices are drawn by `SearchList` (`ui/search-list.tsx`) (REQ-1450).
- **Tables** (`Table`): numbers right-aligned and tabular; on a phone they become cards (existing behaviour).
- **Badges** (`Badge`): the status word, always.
- **Filter chips** (`.adm-filters a`, `.bn-chip`): `aria-current` or `aria-pressed` marks the chosen one.
- **Empty states**: a sentence that says what will show there.
- **Checklists** (`.ready-list`, `.prep-list`): one line each, a mark, the label, the hint while not done.

## Rules for new work

1. Use the shared components first (`components/ui`, `features/admin/ui`, `components/portal-ui`). A new look goes into
   `ui-kit.css` and this guide, not into one page.
2. Keep `data-testid`s and accessible names when restyling: e2e specs find elements by them.
3. Phone first: everything works at 375px wide, nothing scrolls sideways.
4. Motion only with `prefers-reduced-motion: no-preference`, and only transform and opacity.

## Applied in this release

- Every portal layout loads `ui-kit.css` last: buttons, tabs, chips, cards, tables, badges and empty states share one look
  in admin, every staff function (Sales, customer service, Fleet, Finance), field, renter, owner, investor and partner.
- The renter's and owner's pages outside the portal layouts load it too (pay, the three signing pages, the owner application,
  the partner portal); the guard lists them.
- Page heads read the same in every portal: the admin and staff sheets' stronger head selectors are matched in `ui-kit.css`
  (Requests' head is now the exact size and spacing of Bookings', for Admin and for staff).
- Admin > Requests and offers uses the Bookings head (`PageHeader`) and the segmented tabs.
- One-off button corners removed (`.ad .btn--sm`, the revamp tables, the renter's Now actions).

## Left for later

- Page-by-page markup passes (replacing per-page head markup with `PageHeader` beyond Requests; the renter, owner and
  investor heroes keep their own layout, restyled through the shared classes only).
- The field portal keeps its large tap targets (`fd-*`); it shares the button shape and the tokens.

## The phone app (REQ-328, Dec 24)

The native app (`apps/carmacars-native`) wears the same kit. Its values live in one file, `src/theme.ts`, built from the
site's tokens (`web/src/features/design/tokens.ts`, which `check-app.mjs` compares with `tokens.css`).

- **Where a value may be written:** `src/theme.ts`; the look of the shared portal pages in `src/ui/screen/app-skin.ts`
  (over `css.gen.ts`, which is generated: never edit it); and `src/widgets`, because a Home Screen widget cannot read the
  theme. A screen names the token. Shared controls (`src/ui/kit.tsx`) come before a new one.
- **Colours:** `color`. A signed-in screen is an iOS grouped list: `color.grouped` ground, white cards, `groupedText`,
  `groupedLine`. A sheet dims the page with `color.scrim`. Pictures and data keep their own colours: game art, the dark live
  map and tracker, car paint swatches, the field kinds on a PDF.
- **Red:** `color.red` for the one primary action of a view, what needs someone now, and an error beside its words.
  `redOnInk` on black. Never another red.
- **Fonts:** `font`. Weight is the font file (`font.semi`), never `fontWeight`. Codes and keys: `font.mono`.
- **Sizes:** a `type` style first; else `textSize` (12 to 38, the site's scale). No size as a number.
- **Touch:** 48 points (`TOUCH`); 44 is the least, `hitSlop` counted. A smaller drawing gets `hitSlop`.
- **Corners:** `radius` (4, 6, 12, 16, pill) or a circle.
- **Movement:** 300 ms or less (`motion`), except a loop; none with Reduce Motion.

The guard: `apps/carmacars-native/scripts/style-rules.mjs` (the app's `npm run check`, ci.yml fast, preflight). It cannot
judge whether red is used well, a control with no stated size, or Reduce Motion: a reviewer does.
`style-rules.baseline.json` holds the breaches from before the rule and only shrinks (`--update`). `style-allow: reason` on
the line lets one through.

## The public site (Release 41)

The owner: "A lot of the buttons and stuff on the actual public pages don't follow the design language ... for the portals."
The public sheets (`core.css`, `pages.css`, `app.css`, `seo.css`, `vehicles.css`) now use the same tokens, with no page-level rules:

- Pills: icon buttons, the header's search button, the Google sign-in button, the quantity stepper, badges, perks, filter
  chips (a grey hairline, black on hover, as the portals' chips) and the segmented control (grey track, black pill, red underline).
- Cards (16px, hairline, the soft shadow): panels, the search panel, the request form's sections, hub and guide cards,
  careers cards, the vehicle pages' request box.
- Tiles (12px): choices and add-ons in the request form, the calendar and seat boxes, the address lookup, car photos in cards.
- A button that is working: `aria-busy="true"` on a `.btn` shows the spinner and blocks a second press.


## Release 49: the reels' polish pass

The owner's design reels 6 to 10 (UX laws, app launch speed, button rules, App Store review, 20 polish details) are now
rules 9 to 18 of the definition of done (`docs/blueprint/00-overview.md`, section 11). Applied in this release:

- Buttons: hover only with a mouse (a tapped button on a phone no longer stays dark); a pressed colour on every device;
  disabled drops the shine and shadow; small buttons are 44px under a finger; no double-tap zoom or text selection on a press.
- Type: headlines balanced and body copy `pretty` everywhere; table cells, badges, counts, prices and totals in tabular numbers.
- Cards draw smooth continuous corners where the browser supports `corner-shape`.
- Errors: a crashed page in the admin, staff, renter, owner or investor portal shows inside the portal
  (`components/ui/PortalError.tsx`), not the full-screen site error. The investor area has its loading skeleton.
- Toasts, the cookie bar, the stuck-help bar and the phone's next-step bar clear the home bar (safe-area insets).
- The app: opens on the saved snapshot of the account and the site's settings (no request before first paint), skeletons
  in place of spinners, a pressed scale on buttons and cards, tabular numbers on money.

Kept as they are, on purpose: the "are you sure" questions before actions that email someone or cannot be taken back
(issuing an invoice, revoking a key, merging renters); an undo toast fits only actions the server can hold back.

## REQ-151 (Nov 28): one kit, guarded

The owner: "the UI across all the portals isn't the exact same ... it should look very clean, like the rest of the design styles."

- Colours: every portal sheet reads the tokens in `styles/tokens.css`. A raw hex value is allowed only where a token is
  defined (`--name: #hex`). One shade per status: `--ui-ok`, `--ui-ok-bg`, `--ui-ok-strong`, `--ui-warn`, `--ui-warn-bg`,
  `--ui-warn-line`. The made-up names some sheets read (`--c-ink`, `--muted`, `--r-md`, `--fs-md` and the like) are gone.
- Corners: only the kit's: `--ui-r-pill` (999px), `--ui-r-card` (16px), `--ui-r-tile` (12px), `--r-2` (6px, inputs),
  `--r-1` (4px, small marks), 0 or 50%. The one-off 8, 10 and 14px corners now snap to the nearest of these.
- Groups of controls (a quiz question, a set of choices): `.ui-group` with its legend inside the box, `.option` for each
  choice, `.option.is-right` / `.is-wrong` for a marked answer. The academy quiz uses it.
- `--font-mono` is a token now; no sheet keeps its own monospace stack.
- Inline styles in pages take tokens too: no hex colour and no corner of their own.
- The guard: `web/tests/lint/ui-kit-rules.mjs` (the REQ-151 rules, part of `npm run lint` since Dec 13) fails on any of these. Exempt on purpose:
  the games' art, the dark live map and tracker screens, the portable kit shared with other brands, the academy practice's drawing of a phone, Google's sign-in
  button, the colour swatch, the crash screens (they draw without the site's sheets), chart series colours and the card
  form's appearance object (Stripe reads plain values).

## Layers and polish (Dec 4, REQ-589, 590, 235, 238, 243)

- Shadow scale in `tokens.css`: `--shadow-1` resting card (also `--ui-shadow`), `--shadow-2` raised (hover, sticky),
  `--shadow-3` floating (menus, toasts), `--shadow-4` sheets and dialogs. Each is a tight contact shadow plus a soft wide
  one. Use these; never a one-off `box-shadow`.
- The menu button (and any button with `aria-expanded` or `aria-haspopup`) never shows the "Done" tick; "Menu", "Close",
  "Open" and "More" are not finishing actions (`portable/motion/feedback.ts`).
- Pay buttons carry `pay-thumb`: on a phone they stay pinned at the bottom of the form, clear of the home bar.
- Search filters on a phone are a bottom sheet over a dimmed page (`.filters` in `pages.css`).
- Keyboard: text fields in a form get the Next key, the last one Done (`portable/motion/runtime.ts`); a field's own
  `enterKeyHint` wins.

## Moments (Dec 4)

The scenes over the page (sent, confirmed, offer, signed, review, tier: `features/motion/moment.ts`, `styles/motion.css`)
play 1 to 2 seconds on a dim scrim: a 300 ms pop for the mark, then the rest, a hold, a fade. At 300 ms in total they could
not be seen (the owner: they "look like shit"). Check them with a screenshot strip, not by reading the CSS.

## REQ-678: the vehicle page sections (Dec 5)

The search page kit (`web/src/styles/seo-kit.css`, `features/seo/kit`) draws every vehicle page section:

- A fold per section (`KitFold`) with its line icon beside the heading (`icon`, the kit's set in `kit/icons.tsx`: gauge,
  fuel, drop, camera, palette and bag were added) and the jump chips (`KitToc`) at the top of the page.
- Bar charts (`.sk-bars`): a grey pill track, a black fill, the value printed beside each bar (colour is never the only
  signal), the caption above. The width is a token-free percentage in `--w`.
- The luggage fit tool (`.sk-fit`): a 12px tile on grey, pill buttons for the counts, 16px fields, the result as a status line
  with its word ("Fits by volume" or "Too much by volume"), red only beside that word.

## Button reel (owner's reel "12 Creative Button Interactions", UI LAB 005)

Kept from before: ripple, band of light, pressed scale, success tick morph, error shake. Added in `motion-kit.css` and
`Effects.tsx`: a spotlight under the pointer on every `.btn`, a small magnetic pull on `.btn--primary`, a 3D ledge that the
press squashes on large primary buttons, a sweeping bar on a working button (`aria-busy`), and the quiet button's underline
drawing in. Mouse and full motion only; reduced motion and phones keep the plain button. Skipped on purpose: liquid fill,
border chase, split reveal (they fight the one-colour pill rule and the hover colours in `core.css`).

Toggle reel (UI LAB 007): an on/off setting uses `<input type="checkbox" role="switch" className="switch">` (motion-kit.css): the knob springs across and stretches while pressed; reduced motion keeps the plain switch. A checkbox that picks items from a list stays a checkbox.
