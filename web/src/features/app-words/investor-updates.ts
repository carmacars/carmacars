// The investor Updates page's areas, release types and filter (release 29; features/investor/updates.ts has the note
// parser and the deny list). Shared by the website's page and the app's screen (REQ-844). No imports.

export const AREAS = ['Renters', 'Owners', 'Staff tools', 'Partners', 'Website & search', 'Reliability & security'] as const;
export type Area = (typeof AREAS)[number];
export interface ReleaseNote { release: string; title: string; date: string; seq: number; summary: string; changes: string[]; areas: Array<{ area: Area; items: string[] }> }
export type Update = Omit<ReleaseNote, 'changes'>;

/** Search and area filter of the page (case-insensitive words, all must match an item, its release's title or summary). */
export function filterUpdates(list: Update[], q: string, area: Area | ''): Update[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return list.map((u) => {
    const head = `${u.title} ${u.summary} ${u.date}`.toLowerCase();
    const areas = u.areas.filter((a) => !area || a.area === area)
      .map((a) => ({ area: a.area, items: a.items.filter((i) => words.every((w) => `${head} ${i.toLowerCase()}`.includes(w))) }))
      .filter((a) => a.items.length);
    return { ...u, areas };
  }).filter((u) => u.areas.length);
}

// ---------------------------------------------------------------- what investor material never says
// Fleet size and car counts, utilization, insurance premiums or details, internal costs, margins, vendor pricing, pay;
// any other business than CarmaCars; names (only "the founders"; the owners' names: web/tests/lint/private-names.mjs); personal data; security weak points; incident details.
