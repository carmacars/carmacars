import { useState } from 'react';
import { View } from 'react-native';
import { space } from '@/theme';
import { Button } from '@/ui/kit';
import { usePortalAct } from '@/api/portal';
import type { ClientComp, ClientProps } from '../types';
import { Msg } from './parts';

// web features/listing/StartListing.tsx: "Add listing photos" on an owner's vehicle starts the listing; an owner's listing
// always goes to staff review before it is published.
type P = { vehicleId: string; label?: string };
function Start({ p: { vehicleId, label = 'Add listing photos' }, ctx }: ClientProps<P>) {
  const act = usePortalAct();
  const [err, setErr] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const go = async () => {
    setPending(true);
    const r = await act('fn', 'ssales.listingStart', { vehicle_id: vehicleId });
    setPending(false);
    if (r.ok) ctx.reload(); else setErr(r.message);
  };
  return (
    <View style={{ gap: space.sm }}>
      <Button testID="listing-start" label={pending ? 'Starting' : label} busy={pending} onPress={() => void go()} style={{ alignSelf: 'flex-start' }} />
      {err ? <Msg ok={false} text={err} /> : null}
    </View>
  );
}
export const StartListing: ClientComp<P> = (props) => <Start {...props} />;
