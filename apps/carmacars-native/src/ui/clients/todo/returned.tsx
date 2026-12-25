import { useState } from 'react';
import { Button, Notice } from '@/ui/kit';
import { SLICE2_CLIENTS } from '../index';
import type { ClientComp } from '../types';
import { RowButton } from '../common/parts';
import { kitVariant, Sheet, useCall } from './parts';

// One-tap return (r32, REQ-713; web features/handover/ReturnedButton.tsx): "Returned" opens the one-screen check-out
// (photos, dashboard reading, a note, reuse of the check-in photos, "No photos now"). The check-out itself is the native
// counterpart of HandoverOneScreen, looked up when the sheet opens (it is built once, in its own area).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ONE_SCREEN = 'features/handover/HandoverOneScreen.tsx#HandoverOneScreen';

export const ReturnedButton: ClientComp<{ booking: string; number: string; refresh?: string[]; variant?: 'primary' | 'ghost'; testId?: string }> = ({ p, ctx }) => {
  const { booking, number, refresh = [], variant = 'primary', testId } = p;
  const id = testId ?? `returned-${number}`;
  const [open, setOpen] = useState(false);
  // Today and the due list only know the number; the photo upload needs the booking's id
  const [uid, setUid] = useState<string | null>(UUID.test(booking) ? booking : null);
  const [bad, setBad] = useState('');
  const { run } = useCall();
  const show = () => {
    setOpen(true);
    if (!uid) void run((act) => act<{ id: string }>('fn', 'todo.handoverBookingId', { number })).then((r) => (r.ok ? setUid(r.data.id) : setBad(r.message)));
  };
  const OneScreen = SLICE2_CLIENTS[ONE_SCREEN];
  return (
    <>
      <RowButton label="Returned" variant={kitVariant(variant)} hint="Opens the check-out" onPress={show} testID={id} />
      <Sheet open={open} onClose={() => setOpen(false)} title={`Check out ${number} (return)`} testID={`${id}-dialog`}>
        {bad ? <Notice tone="bad">{bad}</Notice> : null}
        {uid && OneScreen ? <OneScreen p={{ booking: uid, number, kind: 'return', who: 'staff', refresh }} ctx={ctx} /> : null}
        <Button label="Close" variant="outline" onPress={() => setOpen(false)} />
      </Sheet>
    </>
  );
};
