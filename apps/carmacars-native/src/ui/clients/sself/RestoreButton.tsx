import { useState } from 'react';
import { View } from 'react-native';
import type { ClientComp } from '../types';
import { Button, Notice, Small } from '@/ui/kit';
import { useFn } from './parts';

// app/staff-restore/RestoreButton: asks for a staff member's access back, with the token from the email link.
export const RestoreButton: ClientComp<{ token: string }> = ({ p }) => {
  const fn = useFn();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  if (msg?.ok) return <Notice tone="ok">{msg.message}</Notice>;
  return (
    <View>
      {msg ? <Notice tone="bad">{msg.message}</Notice> : null}
      <Button label={busy ? 'Sending…' : 'Restore my access'} busy={busy} disabled={!p.token} testID="restore-request"
        onPress={() => void (async () => {
          setBusy(true);
          const r = (await fn('restore', { token: p.token }).catch(() => null)) as { ok: true; data: { message: string } } | { ok: false; message: string } | null;
          setMsg(r ? { ok: r.ok, message: r.ok ? r.data.message : r.message } : { ok: false, message: 'Something went wrong. Try again.' }); setBusy(false);
        })()} />
      {!p.token ? <Small>Open the link from the email we sent you: this page needs it to know whose access to restore</Small> : null}
    </View>
  );
};
