import { useState } from 'react';
import { Text, View } from 'react-native';
import { space, type } from '@/theme';
import { Button, Notice } from '@/ui/kit';
import type { ClientComp } from '../types';
import { useCall, useRun } from '../booking/parts';

// The updated terms step (web features/terms/TermsAccept.tsx, REQ-178; REQ-1131: every website feature in the app). One
// tap accepts the version (recorded with the time and the device, as on the site), then the next one or the portal. I do
// not accept keeps the portal closed and says how to reach us.
type Contact = { email: string | null; phone: string | null };

export const TermsAccept: ClientComp<{ id: string; sha: string; portal: string; title: string }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const [pending, run] = useRun();
  const [err, setErr] = useState<string | null>(null);
  const [declined, setDeclined] = useState<Contact | null>(null);
  const accept = () => run(async () => {
    setErr(null);
    const r = (await fn('smisc.termsAccept', { id: p.id, sha: p.sha, portal: p.portal })) as { ok: boolean; message?: string };
    if (!r.ok) { setErr(r.message ?? 'Not saved. Try again.'); return; }
    ctx.reload();
  });
  const decline = () => run(async () => {
    setErr(null);
    const r = (await fn('smisc.termsDecline', { id: p.id })) as { ok: true; data: { contact?: Contact } | null } | { ok: false; message?: string };
    if (!r.ok) { setErr(r.message ?? 'Not saved.'); return; }
    setDeclined(r.data?.contact ?? { email: null, phone: null });
  });
  return (
    <View style={{ gap: space.sm }} testID="terms-accept-box">
      <Text style={type.small}>By tapping the button you accept the updated {p.title}.</Text>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Button label={pending ? 'Saving' : 'Accept new terms'} size="lg" busy={pending} onPress={accept} testID="terms-accept" />
      {declined ? (
        <Notice tone="warn" testID="terms-declined">
          {`Your portal stays closed until you accept. Questions about the change? Contact us${declined.email ? ` at ${declined.email}` : ''}${declined.phone ? ` or call ${declined.phone}` : ''}. You can accept above at any time.`}
        </Notice>
      ) : <Button label="I do not accept" variant="ghost" disabled={pending} onPress={decline} testID="terms-decline" />}
    </View>
  );
};
