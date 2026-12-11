import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { Button, Notice } from '@/ui/kit';
import { usePortalAct } from '@/api/portal';
import type { ClientComp } from '../types';
import { Go } from './parts';

// web/src/features/insurance/DraftGone.tsx: an unfinished rental opened from its link that is no longer open says what
// became of it; a discarded one comes back with Restore it (nothing typed is ever lost).
type P = { draft: { id: string; status: string; booking_number: string | null; closed_by: string | null; finished_at: string | null; data?: { form?: string } } | null; base: '/admin' | '/staff' | '/staff/field' };

export const DraftGone: ClientComp<P> = ({ p, ctx }) => {
  const { draft, base } = p;
  const act = usePortalAct();
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!draft) return <View testID="draft-gone"><Notice tone="bad">That unfinished rental is not there: it may have been typed on another account.</Notice></View>;
  const when = draft.finished_at ? new Date(draft.finished_at).toLocaleString('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const portal = base === '/staff/field' ? '/staff' : base;
  const form = draft.data?.form === 'insurer' ? `${portal}/insurance-replacements/new` : base === '/staff/field' ? '/staff/field/rentals/new' : `${base}/bookings/new`;
  if (draft.status === 'done') return (
    <View testID="draft-gone"><Notice tone="ok">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
        <Text style={[type.body, { color: color.ok }]}>That unfinished rental was added{draft.booking_number ? ' as ' : ''}</Text>
        {draft.booking_number ? <Go label={draft.booking_number} href={`${portal}/bookings/${draft.booking_number}`} ctx={ctx} /> : null}
        <Text style={[type.body, { color: color.ok }]}>{when ? ` on ${when}` : ''}.</Text>
      </View>
    </Notice></View>);
  const restore = async () => {
    setPending(true);
    const r = await act('fn', 'trips.insuranceDo', { action: 'draft_restore', p: { id: draft.id } });
    setPending(false);
    if (!r.ok) { setErr(r.message); return; }
    ctx.open(`${form}?draft=${draft.id}`); ctx.reload();
  };
  return (
    <View testID="draft-gone">
      <Notice tone="bad">
        <Text style={[type.body, { color: color.red, marginBottom: space.sm }]}>That unfinished rental was discarded{draft.closed_by ? ` by ${draft.closed_by}` : ''}{when ? ` on ${when}` : ''}. Nothing typed is lost: restore it to finish it.</Text>
        <Button label="Restore it" busy={pending} onPress={() => void restore()} testID="draft-restore" />
        {err ? <Text style={[type.body, { color: color.red }]}>{err}</Text> : null}
      </Notice>
    </View>);
};
