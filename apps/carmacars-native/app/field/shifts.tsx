import { View } from 'react-native';
import { Stack } from 'expo-router';
import { forgetLoaded, useAct, useApp, useLoad } from '@/app-state';
import { clock, when } from '@/logic/format';
import { openSite } from '@/native';
import { Raised } from '@/ui/clients/phone/work';
import { rowLook } from '@/ui/screen/place';
import { Nothing, SectionHead } from '@/ui/look';
import { Busy, Button, Failed, Notice, Screen } from '@/ui/kit';

// My shifts, and the open shifts to claim. The database holds the rules (who may take which shift, how late one can be
// given up) and answers a claim it refuses with the reason.
type Slot = { id: string; starts_at: string; ends_at: string; note: string | null; standing?: boolean };
interface Shifts { locked: boolean; mine: Slot[]; open: Array<Slot & { capacity: number; taken: number; mine: boolean }>; offers: Array<{ id: string; starts_at: string; ends_at: string; from: string }>; late_cancels: number }
const line = (s: { id: string; starts_at: string; ends_at: string }) => ({ id: s.id, icon: 'calendar', title: when(s.starts_at, false), sub: `${clock(s.starts_at)} to ${clock(s.ends_at)}` });
const NO = { open: () => undefined };

export default function ShiftsScreen() {
  const { api, config } = useApp();
  const shifts = useLoad<Shifts>('field.shifts', () => api.call('field.shifts') as Promise<{ ok: true; data: Shifts } | { ok: false; code: string; message: string }>);
  const { busy, error, act } = useAct();
  const run = async (action: 'shift_take' | 'shift_drop' | 'offer_claim', p: Record<string, unknown>, key: string) => {
    const r = await act(key, () => api.call('field.act', { body: { action, p } }));
    if (r.ok) { forgetLoaded('field.today'); shifts.reload(); }
  };
  if (shifts.loading) return <Busy label="Loading shifts" />;
  if (!shifts.data) return <Failed message={shifts.error ?? 'The shifts could not be loaded.'} onRetry={shifts.reload} />;
  const s = shifts.data;
  const open = s.open.filter((x) => !x.mine && x.taken < x.capacity);
  return (
    <Screen onRefresh={shifts.reload} refreshing={shifts.refreshing} testID="shifts" grouped>
      <Stack.Screen options={{ title: 'Shifts' }} />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {s.locked ? <Notice tone="warn">Shifts are locked for you right now. Ask your manager.</Notice> : null}
      <View style={{ gap: 14 }}>
        <View><SectionHead title="Mine" count={s.mine.length || null} style={{ marginTop: 0 }} />
          {s.mine.length ? <Raised ctx={NO} rows={s.mine.map((x) => ({ ...line(x), note: [x.note, x.standing ? 'Every week' : null].filter(Boolean).join(' · ') || null,
            act: <Button label="Give up" {...rowLook('row', false)} size="sm" flat onPress={() => void run('shift_drop', { slot: x.id }, `drop-${x.id}`)} busy={busy === `drop-${x.id}`} /> }))} /> : <Nothing icon="calendar" title="No shifts yet" body="Claim one below." />}</View>
        {s.offers.length ? <View><SectionHead title="Offered to you" count={s.offers.length} style={{ marginTop: 4 }} />
          <Raised ctx={NO} rows={s.offers.map((o) => ({ ...line(o), note: `From ${o.from}`, act: <Button label="Claim" {...rowLook('row', false)} size="sm" flat onPress={() => void run('offer_claim', { id: o.id }, `offer-${o.id}`)} busy={busy === `offer-${o.id}`} /> }))} /></View> : null}
        <View><SectionHead title="Open shifts" count={open.length || null} style={{ marginTop: 4 }} />
          {open.length ? <Raised ctx={NO} rows={open.map((x) => ({ ...line(x), testId: `open-${x.id}`, note: x.note, pills: [{ label: `${x.capacity - x.taken} of ${x.capacity} places left`, tone: 'ok' as const }],
            act: <Button label="Claim this shift" {...rowLook('row', false)} size="sm" flat onPress={() => void run('shift_take', { slot: x.id }, `take-${x.id}`)} busy={busy === `take-${x.id}`} testID={`claim-${x.id}`} /> }))} /> : <Nothing icon="clock" title="No open shifts right now" body="New ones arrive as alerts." />}</View>
        <Button label="Availability, swaps and pay on carmacars.ca" variant="outline" onPress={() => void openSite('/staff/field/shifts', config?.site_url)} />
      </View>
    </Screen>
  );
}
