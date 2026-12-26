import { useCallback, useEffect, useState } from 'react';
import { handCall, type CardRef, type DeskInsurer, type InsurerDesk } from '../../../../../../web/src/features/caller/desk.ts';
import { pruneDismissed, type InsurerCard, type LiveCall } from '../../../../../../web/src/features/caller/model.ts';
import { phoneRead, refused } from './voice';

// The caller pop-up's state for this run of the app, shared by every page that carries the pop-up (the website keeps it in
// the browser): the closed and minimized calls, the helper's Hide, and the claims card opened by hand (REQ-1324). A card
// opened by hand belongs to the person who opened it: by is their user id.
export interface PopupState { dismissed: Record<string, number>; minimized: Record<string, number>; helpHidden: boolean; hand: { by: string; call: LiveCall } | null }
let state: PopupState = { dismissed: {}, minimized: {}, helpHidden: false, hand: null };
const subs = new Set<() => void>();
export const popupState = (): PopupState => state;
export function subscribePopup(f: () => void): () => void { subs.add(f); return () => { subs.delete(f); }; }
export function setPopup(p: Partial<PopupState>): void {
  const now = Date.now();
  state = { ...state, ...p };
  state = { ...state, dismissed: pruneDismissed(state.dismissed, now), minimized: pruneDismissed(state.minimized, now) };
  for (const f of subs) f();
}

/** Opens a company's claims card with no call behind it (the Insurance tab, the "On the phone with" alert). */
export async function openInsurerCard(ref: CardRef, by: string): Promise<void> {
  const card = await phoneRead<InsurerCard | null>('insurer_card', { insurer_id: ref.insurer_id, ...(ref.adjuster_id ? { adjuster_id: ref.adjuster_id } : {}) });
  if (!card) throw new Error('That insurance company was not found.');
  const call = handCall(card, new Date().toISOString());
  const minimized = { ...state.minimized };
  delete minimized[call.id];
  setPopup({ hand: { by, call }, minimized });
}

/** Every company to call, read while `on`. refused: this person does not work insurance replacements. */
export interface Desk { at: 'loading' | 'ready' | 'failed' | 'refused'; list: DeskInsurer[]; maySave: boolean; reload: () => void }
export function useDesk(on: boolean): Desk {
  const [d, setD] = useState<Pick<Desk, 'at' | 'list' | 'maySave'>>({ at: 'loading', list: [], maySave: false });
  const reload = useCallback(() => {
    phoneRead<InsurerDesk>('insurer_desk').then((r) => setD({ at: 'ready', list: r.insurers, maySave: !!r.may_save }),
      (e: unknown) => setD((x) => (refused(e) ? { at: 'refused', list: [], maySave: false } : x.at === 'ready' ? x : { at: 'failed', list: [], maySave: false })));
  }, []);
  useEffect(() => { if (on) reload(); }, [on, reload]);
  return { ...d, reload };
}
