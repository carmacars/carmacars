// Mirrors web/src/features/app-shell/AppUnlockCard.tsx
import { useState } from 'react';
import { Platform } from 'react-native';
import { Card, Check, H3, Small } from '@/ui/kit';
import { useApp } from '@/app-state';
import type { ClientComp } from '../types';

// The app's own lock (src/app-state.tsx) is the Face ID or fingerprint unlock: hidden on a phone without one set up.
export const AppUnlockCard: ClientComp = () => {
  const app = useApp();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (!app.lockAvailable) return null;
  const label = Platform.OS === 'ios' ? 'Face ID or Touch ID' : 'your fingerprint';
  const toggle = async (next: boolean) => {
    setBusy(true); setMsg(null);
    try {
      if (!(await app.setLockEnabled(next))) { setMsg(next ? `${label} did not confirm. Unlock stays off.` : null); return; }
      setMsg(next ? `On. CarmaCars asks for ${label} when it opens.` : 'Off.');
    } finally { setBusy(false); }
  };
  return (
    <Card testID="app-unlock-card">
      <H3>App lock</H3>
      <Check sw label={`Unlock with ${label}. Asked when the app opens and after 5 minutes away, not after a quick look at another app. On this phone only.`} on={app.lockEnabled} onChange={(v) => { if (!busy) void toggle(v); }} testID="app-unlock-switch" />
      {msg ? <Small>{msg}</Small> : null}
    </Card>
  );
};
