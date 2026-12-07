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
/** The words of some nodes, as one line. */
export function textOf(ns: SNode[] | undefined): string {
  let s = '';
  for (const n of ns ?? []) s += n.t === 'text' ? n.v : n.t === 'el' ? (n.tag === 'br' ? ' ' : textOf(n.kids)) : textOf(n.kids);
  return s.replace(/\s+/g, ' ').trim();
}
/** The classes of an element. */
export const classes = (n: SNode): string[] => (n.t === 'el' && typeof n.a?.className === 'string' ? n.a.className.split(/\s+/).filter(Boolean) : n.t === 'c' && typeof n.p.className === 'string' ? n.p.className.split(/\s+/).filter(Boolean) : []);
