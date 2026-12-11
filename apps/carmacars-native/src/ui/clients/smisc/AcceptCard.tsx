import { useState } from 'react';
import { Text, View } from 'react-native';
import { usePortalAct } from '@/api/portal';
import { Button, Field, Notice, Small } from '@/ui/kit';
import { space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Why } from './Why';

// features/card/AcceptCard.tsx: "Accept this card", shown to staff when the card's name differs from the renter's. The
// booking was not blocked; this records that a person checked it, with a short reason (acceptCardName).
export const AcceptCard: ClientComp<{ booking: string; cardholder: string | null; renter: string }> = ({ p, ctx }) => {
  const act = usePortalAct();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);
  if (msg?.ok) return <Text accessibilityLiveRegion="polite" style={type.small} testID="card-accepted">{msg.text}</Text>;
  const short = reason.trim().length < 4;
  const accept = async () => {
    setPending(true);
    const r = await act('fn', 'smisc.acceptCard', { booking: p.booking, reason: reason.trim() });
    setPending(false);
    setMsg(r.ok ? { ok: true, text: 'Card accepted. The reason is in the booking history.' } : { ok: false, text: r.message });
    if (r.ok) ctx.reload();
  };
  return (
    <View style={{ gap: space.sm }} testID="card-name-check">
      <Small>The name on the card ({p.cardholder ?? 'not given'}) is not quite the renter's ({p.renter}). The booking went ahead. Check the card and the licence, then accept it or contact the renter.</Small>
      {!open ? <Button label="Accept this card" variant="outline" onPress={() => setOpen(true)} testID="card-accept-open" style={{ alignSelf: 'flex-start' }} />
        : <View>
          <Field label="Why this card is fine" maxLength={300} value={reason} onChangeText={setReason} placeholder="Middle name on the card; licence seen" testID="card-accept-reason" />
          <Button label={pending ? 'Saving' : 'Accept this card'} busy={pending} disabled={short} onPress={() => void accept()} testID="card-accept"
            hint={short ? 'Write the reason first (4 characters or more)' : undefined} />
          <Why why={short ? 'Write the reason first (4 characters or more)' : null} testID="why-acceptcard-23" />
          <Button label="Cancel" variant="ghost" onPress={() => setOpen(false)} />
        </View>}
      {msg && !msg.ok ? <Notice tone="bad">{msg.text}</Notice> : null}
    </View>
  );
};
