import type { MenuLink, PageTab } from '../portal-nav/tabs.ts';
import { INVESTOR_DOC_TAB_LIST, INVESTOR_NAV } from '../app-words/investor.ts';

// The investor portal's menu (r27 portals; r29: Updates): six links. Live sheets are the investor's own model (r27-invsheets);
// Documents holds the statements, the documents to sign and the investor's files on one page; the deck shows while an
// Admin shares it; r50: Business documents (the library of 4300). Nothing here reads the fleet. The links and labels are in
// app-words (REQ-844: the app's investor tab shows the same). Pure: InvestorNav and the unit tests read it.
export const INVESTOR_MENU: MenuLink[] = INVESTOR_NAV.map((l) => ('also' in l ? { ...l, also: [...l.also] } : { ...l }));

export const INVESTOR_DOCUMENT_TABS: PageTab[] = INVESTOR_DOC_TAB_LIST.map((t) => ({ ...t }));

export const INVESTOR_MOVED: Record<string, [string, string | null]> = {
  '/investor/statements': ['/investor/documents', 'statements'],
  '/investor/sign': ['/investor/documents', 'sign']
};
