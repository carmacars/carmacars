import { useScope } from './css';

// Where a button of a portal page sits decides how it looks in the app (REQ-998, Dec 12 design pass, one rule for every
// page and every action control: links, host buttons, Act):
// - 'head': a page's own actions (its head row): small flat buttons, the primary one filled;
// - 'card': inside a card or a list row: a red text action, never a filled button (a To do screen had ten red pills);
// - 'page': elsewhere, the kit's flat button (the 3D ledge stays for the app's own screens).
const HEAD_ROWS = ['ad-head__actions', 'bk-head__acts', 'ad-today__actions', 'pt-card__head', 'pu-hero__actions'];
const CARD_ROWS = ['pt-card', 'ad-card', 'lt-list', 'ad-list', 'gd-item', 'ad-row', 'va-next'];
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
