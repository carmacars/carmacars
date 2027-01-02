import { useCallback } from 'react';
import { useFocusEffect } from 'expo-router';
// What an agent's question never opens over by itself (REQ-1560): a call (ui/clients/sphone/voice.ts says so), and a screen that
// holds the person: a signature, a pickup or return with its photos, another question.
let call = false;
let holds = 0;
export const setOnCall = (on: boolean) => { call = on; };
export const isBusy = () => call || holds > 0;
/** The screen holds the person while it is the one in front; gone to another screen, it no longer does. */
export function useHoldsScreen(on = true): void {
  useFocusEffect(useCallback(() => {
    if (!on) return undefined;
    holds += 1;
    return () => { holds -= 1; };
  }, [on]));
}
