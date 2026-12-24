import { useScope } from './css';

// Where a button of a portal page sits decides how it looks in the app (REQ-998, Dec 12 design pass, one rule for every
// page and every action control: links, host buttons, Act):
// - 'head': a page's own actions (its head row): small flat buttons, the primary one filled;
// - 'card': inside a card or a list row: a red text action, never a filled button (a To do screen had ten red pills);
// - 'page': elsewhere, the kit's flat button (the 3D ledge stays for the app's own screens).
const HEAD_ROWS = ['adm-head__actions', 'bk-head__acts', 'adm-today__actions', 'pt-card__head', 'pu-hero__actions'];
const CARD_ROWS = ['pt-card', 'adm-card', 'lt-list', 'adm-list', 'gd-item', 'adm-row', 'va-next'];
export type ButtonPlace = 'head' | 'card' | 'page' | null;
/** null outside a drawn portal page (the app's own screens keep their buttons as they are). */
export function useButtonPlace(): ButtonPlace {
  const { chain } = useScope();
  if (!chain.length) return null;
  for (let i = chain.length - 1; i >= 0; i--) {
    const c = chain[i]!.cls;
    if (c.some((x) => HEAD_ROWS.includes(x))) return 'head';
    if (c.some((x) => CARD_ROWS.includes(x))) return 'card';
  }
  return 'page';
}

/** Whether a control sits on one of the app's dark panels (app-skin.ts: the black hero, the red Next up panel): 'red',
 *  'black' or null. Read from the text colour in force, so any page the skin paints dark gets readable buttons. */
export function useOnDark(): 'red' | 'black' | null {
  // the words in force around the control, not its own: a primary button's own white words (the site's .btn--primary) said
  // "dark panel" and turned a card's red text action white on white (REQ-1039, Dec 19: "Add bank account" vanished)
  const { chain, parentText } = useScope();
  const ink = typeof parentText.color === 'string' ? parentText.color.toUpperCase() : '';
  if (ink !== '#FFFFFF' && ink !== '#FFF' && ink !== 'WHITE') return null;
  return chain.some((x) => x.cls.some((k) => RED_PANELS.includes(k))) ? 'red' : 'black';
}
const RED_PANELS = ['va-next'];
