import 'server-only';
import { cache } from 'react';
import { rpc } from '@/lib/db/repo';
import { isListId, LISTS, type ListId } from '@/lib/lists';
import { parseSort, resolveSort, sqlOrder, type SavedSorts, type SortKey } from '@/lib/sort';
import { currentUser } from '@/server/portal/data';
import { viewAs } from '@/server/view-as';

// REQ-1336: the sort a person chose for each list (list_sorts, 7558). Read once a request, by the portal's frame (SortPrefs)
// and by the pages that order in SQL; written by the shared Sort control only.
const SR = { role: 'service_role' as const };

const savedOf = cache(async (user: string | null, partner: string | null): Promise<SavedSorts> =>
  ((await rpc('my_list_sorts', { p_user: user, p_partner: partner } as never, { ...SR, skipViewAs: Boolean(partner) }).catch(() => null)) as SavedSorts | null) ?? {});

/** The signed-in person's saved sorts (viewing as someone: that person's); a list without one opens newest first. */
export async function mySorts(): Promise<SavedSorts> {
  const user = await currentUser().catch(() => null);
  return user ? savedOf(user.id, null) : {};
}
/** A referral partner's saved sorts (the page has checked their link). */
export const partnerSorts = (partner: string): Promise<SavedSorts> => savedOf(null, partner);

/** The sort of a list the page orders in SQL: the address, else the saved choice, else newest first. */
export async function listSort(address: string | undefined, list: ListId, options: readonly SortKey[]): Promise<SortKey> {
  return resolveSort(address, await mySorts(), list, options, 'newest');
}

/** The same as admin_list's order and asc, for a capped read by the list's own date: Oldest first starts at the oldest row. */
export async function listOrder(address: string | undefined, list: ListId): Promise<{ order: string; asc: boolean }> {
  return sqlOrder(await listSort(address, list, ['newest', 'oldest']), { created: LISTS[list] });
}

/** Saves a choice for the signed-in person, or for the partner whose link it came with. Nothing is saved while viewing as someone. */
export async function saveListSort(x: { list?: unknown; sort?: unknown; partner?: unknown; key?: unknown }): Promise<boolean> {
  const sort = typeof x.sort === 'string' ? parseSort(x.sort) : null;
  if (!sort || !isListId(x.list)) return false;
  if (typeof x.partner === 'string') {
    const { loadPortal } = await import('@/server/referral/portal');
    if (typeof x.key !== 'string' || !(await loadPortal(x.partner, x.key))) return false;
    await rpc('list_sort_save', { p_user: null, p_list: x.list, p_sort: sort, p_partner: x.partner } as never, { ...SR, skipViewAs: true });
    return true;
  }
  const user = await currentUser();
  if (!user || (await viewAs())) return false;
  await rpc('list_sort_save', { p_user: user.id, p_list: x.list, p_sort: sort }, SR);
  return true;
}
