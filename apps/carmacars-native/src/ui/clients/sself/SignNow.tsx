import { useState } from 'react';
import { View } from 'react-native';
import type { ClientComp } from '../types';
import { Button, Notice } from '@/ui/kit';
import { useFn } from './parts';

// features/staff-onboarding/SignNow: the agreement step's one button. It makes the agreement when there is none yet and
// opens it to sign; otherwise it says what is missing.
export const SignNow: ClientComp<{ label: string; primary?: boolean; testId?: string }> = ({ p, ctx }) => {
  const fn = useFn();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const testId = p.testId ?? 'welcome-sign-now';
  const go = async () => {
    setBusy(true); setMsg('');
    const r = (await fn('signNow').catch(() => null)) as { ok: true; data: { href: string } } | { ok: false; message: string } | null;
    setBusy(false);
    if (r?.ok) { ctx.open(r.data.href); return; }
    setMsg(r?.message ?? 'Something went wrong. Try again.');
    ctx.reload();
  };
  return (
    <View>
      <Button label={busy ? 'Getting your agreement' : p.label} variant={p.primary === false ? 'outline' : 'primary'} busy={busy} onPress={() => void go()} testID={testId} />
      {msg ? <Notice tone="warn">{msg}</Notice> : null}
    </View>
  );
};
