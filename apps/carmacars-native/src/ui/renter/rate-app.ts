import { useEffect } from 'react';
import { Platform } from 'react-native';
import { getFlag, setFlag } from '@/native';

const KEY = 'rate.asked';
const EVERY_DAYS = 120;
/** REQ-1322: once a trip is complete, the phone's own store rating sheet, a few seconds after the thank-you and at most once in
 *  120 days. Everyone is asked the same way, never only happy renters (both stores forbid it); the phone decides whether it shows. */
export function useRateApp(done: boolean): void {
  useEffect(() => {
    if (!done || Platform.OS === 'web') return;
    const t = setTimeout(() => {
      void (async () => {
        const last = Number(await getFlag(KEY) ?? 0);
        if (Date.now() - last < EVERY_DAYS * 86_400_000) return;
        const Store = await import('expo-store-review');
        if (!(await Store.hasAction())) return;
        await setFlag(KEY, String(Date.now()));
        await Store.requestReview();
      })().catch(() => undefined);
    }, 4000);
    return () => clearTimeout(t);
  }, [done]);
}
