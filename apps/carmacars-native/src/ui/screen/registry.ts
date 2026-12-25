// REQ-842: the native counterparts of the website's client components. A portal page arrives as its own tree (the
// mobile API's screen route, web/src/server/mobile/screen.ts); each client component in it is a node named
// "<module file under web/src>#<export>", e.g. "features/admin/Act.tsx#Act" with its props. A counterpart is registered once under that name and is used on
// every page, portal and role that shows the component (REQ-791). Counterparts live in src/ui/screen/c/, one file per
// web module, and are loaded by src/ui/screen/c/index.ts.
import type { ComponentType } from 'react';
import type { SNode } from '../../shared.ts';

export interface ScreenCtx {
  /** The page shown, with its query ("/staff/tolls?bucket=unmatched"). */
  path: string;
  /** The page's title, as the title bar shows it. */
  title?: string;
  /** Opens a link as the site would: the same page with another query in place, another page as a new screen. */
  open(href: string): void;
  /** Loads the page again (after an action). */
  reload(): void;
}
export interface ClientProps { p: Record<string, unknown>; kids?: SNode[]; ctx: ScreenCtx }
export type Counterpart = ComponentType<ClientProps> & {
  /** Drawn inside a line of text (a link in a sentence), not as its own block. */
  inline?: (p: Record<string, unknown>, kids?: SNode[]) => boolean;
};

const REG = new Map<string, Counterpart>();
export function registerClient(id: string, c: Counterpart): void { REG.set(id, c); }
export const clientFor = (id: string): Counterpart | undefined => REG.get(id);
export const registered = (): string[] => [...REG.keys()];

/** A prop that held elements on the web ({ $nodes }), as nodes. */
export function nodesOf(v: unknown): SNode[] {
  if (v && typeof v === 'object' && Array.isArray((v as { $nodes?: unknown }).$nodes)) return (v as { $nodes: SNode[] }).$nodes;
  if (typeof v === 'string' || typeof v === 'number') return [{ t: 'text', v: String(v) }];
  return [];
}
/** Parts that stand on lines of their own: their words never join the ones beside them ("91 cars2017 Audi"). */
const BLOCKS = new Set(['p', 'li', 'div', 'summary', 'details', 'dt', 'dd', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr', 'td', 'th', 'section', 'ul', 'ol']);
/** The words of some nodes, as one line. */
export function textOf(ns: SNode[] | undefined): string {
  const raw = (list: SNode[] | undefined): string => (list ?? []).map((n) => (n.t === 'text' ? n.v : n.t === 'el' && n.tag === 'br' ? ' ' : n.t === 'el' && (BLOCKS.has(n.tag) || /\bpt__count\b/.test(String(n.a?.className ?? ''))) ? ` ${raw(n.kids)} ` : raw(n.kids))).join('');
  return raw(ns).replace(/\s+/g, ' ').trim();
}
/** The classes of an element. */
/** The classes of an element, plus its states as the site's CSS reads them ("[aria-current]", "[aria-current=page]";
 *  scripts/css-native.mjs writes attribute selectors the same way). */
const STATE_ATTRS = ['aria-current', 'aria-pressed', 'aria-selected', 'aria-expanded', 'data-state', 'data-tone', 'open', 'checked', 'disabled'] as const;
export const classes = (n: SNode): string[] => {
  const raw = n.t === 'el' ? n.a?.className : n.t === 'c' ? n.p.className : undefined;
  const out = typeof raw === 'string' ? raw.split(/\s+/).filter(Boolean) : [];
  if (n.t !== 'el' || !n.a) return out;
  for (const k of STATE_ATTRS) {
    const v = (n.a as Record<string, unknown>)[k];
    if (v === undefined || v === null || v === false || v === 'false') continue;
    out.push(`[${k}]`, `[${k}=${v === true ? 'true' : String(v)}]`);
  }
  return out;
};
