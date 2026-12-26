import { useSyncExternalStore } from 'react';
import { getFlag, setFlag } from '@/native';

// REQ-1369 (the owner Dec 24: "there's no way for me to adjust the type of data that's on the widget"): what Automatic shows on this
// phone, picked in Settings > Widget. A choice made on the widget itself (hold it, Edit Widget) wins. Kept with the account it
// belongs to and forgotten at sign-out, so nobody starts with another person's choice.
const FLAG = 'widget.show';
type State = { choices: Array<{ name: string; value: string }>; show: string };
let state: State = { choices: [], show: '' };
let who: string | null = null;
const subs = new Set<() => void>();
const redraws = new Set<() => void>();
const put = (next: State) => { state = next; for (const f of subs) f(); };

/** The person's list after each read of the figures; gives what Automatic shows. */
export async function widgetChoices(user: string, choices: State['choices']): Promise<string> {
  who = user;
  const kept = (await getFlag(FLAG)) ?? '';
  const show = kept.startsWith(`${user}:`) ? kept.slice(user.length + 1) : '';
  put({ choices, show: choices.some((c) => c.value === show) ? show : '' });
  return state.show;
}
export async function forgetChoices(): Promise<void> { who = null; put({ choices: [], show: '' }); await setFlag(FLAG, null); }
export async function chooseWidget(value: string): Promise<void> {
  if (!who) return;
  const show = value === 'auto' ? '' : value;
  put({ ...state, show });
  await setFlag(FLAG, show ? `${who}:${show}` : null);
  for (const f of redraws) f();
}
export const onWidgetChoice = (f: () => void) => { redraws.add(f); return () => { redraws.delete(f); }; };
export const useWidgetChoices = (): State => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state, () => state);
