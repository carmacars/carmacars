// REQ-842: a portal page of the website as plain data for the native app (src/server/mobile/screen.ts builds it from
// the page's own component; apps/carmacars-native/src/ui/screen draws it). No imports: the app reads this file as is.

/** One piece of a page: text, an HTML element, or a client component of the site with its props. */
export type SNode =
  | { t: 'text'; v: string }
  | { t: 'el'; tag: string; a?: Record<string, string | number | boolean>; kids: SNode[] }
  /** c: "<module under src>#<export>", e.g. "features/admin/Act.tsx#Act". In p, element props are { $nodes: SNode[] }
   *  and a server action is { $action: id }. */
  | { t: 'c'; c: string; p: Record<string, unknown>; kids?: SNode[] };

export interface ScreenDoc {
  /** The path asked for, with its query. */
  path: string;
  /** The page's title (its metadata). */
  title: string;
  /** 200 drawn; 307 see redirect; 403 this account does not open it; 404 no such page or not allowed; 413 too long. */
  status: number;
  redirect?: string;
  /** The page inside its portal's frame; the page itself is the <cc-page> element. */
  nodes: SNode[];
  /** The frame's menu (the website's side rail: the role's pages, its counts, the portal switch). */
  menu?: SNode[];
}

/** Sent by an app build whose styles know the class names adm, adm-* and adm__* (REQ-1126, Dec 2026). */
export const SKIN_HEADER = 'x-carmacars-skin';
/** The same page for an app build from before the rename: its styles know ad, ad-* and ad__*. */
export function oldSkin<T>(v: T): T {
  if (Array.isArray(v)) return v.map(oldSkin) as T;
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'className' && typeof x === 'string' ? x.replace(/(^|\s)adm(?=[-_\s]|$)/g, '$1ad') : oldSkin(x)])) as T;
}
