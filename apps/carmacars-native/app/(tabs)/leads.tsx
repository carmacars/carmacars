import { useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAct, useApp, useLoad } from '@/app-state';
import { ago } from '@/logic/format';
import { space, type } from '@/theme';
import { Badge, Busy, Button, Card, Chip, Empty, Failed, Notice, Row, Small, Wrap } from '@/ui/kit';
import { PullActions } from '@/ui/screen/pull-actions';
import { LeadHeatLine } from '@/ui/clients/leads/LeadHeat';
import type { HeatReason } from '@/ui/clients/leads/model';
import { useLiveReload } from '@/ui/clients/sframe/Live';
import { PULL_LISTS } from '../../../../web/src/features/pull-refresh/lists.ts';
import { CarControls, useCarFacts } from '@/ui/clients/common/car-filter';
import { CAR_PARAMS, NO_CAR_CHOICE, type CarChoice } from '@/shared';
import { SortPick, useListSort } from '@/ui/sorted-list';
import { LEAD_SORTS } from '../../../../web/src/features/sales-leads/model.ts';

// Leads for Sales: the pool and my own, claimed with one tap (the database holds the claim rules and the cap). Phone
// numbers are masked exactly as on the site; calling and texting go through the platform from the lead's screen.
export interface LeadRow { id: string; type: 'renter' | 'owner' | 'partner'; source: string; name: string | null; phone: string | null; email: string | null; excerpt: string; vehicle: string | null; fits?: string | null; created_at: string;
  status: string; outcome: string | null; claim: { name: string; until: string; mine: boolean } | null; hold?: { name: string; locked: boolean } | null; hot: boolean; live?: boolean; reasons?: HeatReason[]; new: boolean }
interface Leads { leads: { rows: LeadRow[]; count: number; car_refs?: string[]; mine_active: number; max_active: number; next_claim_at?: string | null }; dashboard: { today: { claimed: number; won: number }; open_pool: number } | null; /** the live updates' topic of the leads */ live?: string | null }
const VIEWS: Array<[string, string, Record<string, string>]> = [['open', 'Open', {}], ['mine', 'Mine', { mine: '1' }], ['new', 'New', { status: 'new' }], ['unclaimed', 'Not claimed', { status: 'unclaimed' }]];

export default function LeadsTab() {
  const { api } = useApp();
  const router = useRouter();
  const [view, setView] = useState('open');
  const q = VIEWS.find(([k]) => k === view)![2];
  const [sort, setSort] = useListSort('leads', LEAD_SORTS);
  const [car, setCar] = useState(NO_CAR_CHOICE);
  const list = useLoad<Leads>(`sales.leads:${view}:${sort}:${Object.values(car).join('|')}`, () => api.call('sales.leads', { query: { ...q, sort, ...Object.fromEntries(Object.entries(CAR_PARAMS).map(([k, name]) => [name, car[k as keyof CarChoice] || undefined])) } }) as Promise<{ ok: true; data: Leads } | { ok: false; code: string; message: string }>);
  useLiveReload(list.data?.live ? [list.data.live] : [], list.reload);
  const refs = list.data?.leads.car_refs ?? null;
  const facts = useCarFacts(refs);
  const { busy, error, act } = useAct();
  const claim = async (id: string) => { const r = await act(id, () => api.call('sales.leadAct', { body: { action: 'lead_claim', p: { lead: id } } })); if (r.ok) list.reload(); };
  if (list.loading) return <Busy label="Loading leads" />;
  if (!list.data) return <Failed message={list.error ?? 'The leads could not be loaded.'} onRetry={list.reload} />;
  const d = list.data.leads;
  // REQ-845: the website's lead tray (lists.ts), each action one of this list's views
  const tray = PULL_LISTS['/staff/sales-leads']!.actions.filter((a) => VIEWS.some(([k]) => k === a.key))
    .map((a) => ({ key: a.key, label: a.label, glyph: a.glyph, onPress: () => setView(a.key) }));
  return (
    <PullActions onRefresh={list.reload} refreshing={list.refreshing} actions={tray} testID="leads" grouped>
      <Wrap style={{ marginBottom: space.md }}>{VIEWS.map(([k, label]) => <Chip key={k} label={label} on={view === k} onPress={() => setView(k)} />)}</Wrap>
      <SortPick value={sort} options={LEAD_SORTS} onChange={setSort} />
      {refs ? <CarControls refs={refs} facts={facts} value={car} onChange={setCar} /> : null}
      <Small style={{ marginBottom: space.md }}>You hold {d.mine_active} of {d.max_active} leads{list.data.dashboard ? ` · ${list.data.dashboard.open_pool} in the pool · ${list.data.dashboard.today.won} won today` : ''}</Small>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {!d.rows.length ? <Empty title="No leads here" body="New leads arrive as alerts when Leads alerts are on in Profile." /> : null}
      {/* cars: the server read only the leads the car filter keeps */ d.rows.map((l) => (
        <Card key={l.id} onPress={() => router.push(`/sales/lead/${l.id}` as never)} label={`Lead ${l.name ?? 'without a name'}`} testID={`lead-${l.id}`}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <Text style={type.h3}>{l.name ?? 'No name yet'}</Text>
              <Small>{[l.type === 'owner' ? 'Owner lead' : l.type === 'partner' ? 'Partner lead' : 'Renter lead', l.source, ago(l.created_at)].join(' · ')}</Small>
            </View>
            {l.new ? <Badge label="New" /> : null}
          </Row>
          <LeadHeatLine hot={l.hot} live={l.live ?? false} reasons={l.reasons ?? []} />
          {l.vehicle ? <Text style={[type.body, { marginTop: space.xs }]}>{l.vehicle}{l.fits ? ` (fits: ${l.fits})` : ''}</Text> : null}
          {l.excerpt ? <Small style={{ marginTop: space.xs }}>{l.excerpt}</Small> : null}
          {l.claim ? <Small style={{ marginTop: space.sm }}>{l.claim.mine ? 'Yours' : `Claimed by ${l.claim.name}`}</Small>
            : l.hold?.locked ? <Small style={{ marginTop: space.sm }}>{l.hold.name} is handling a call</Small>
              : <Button label="Claim" onPress={() => void claim(l.id)} busy={busy === l.id} style={{ marginTop: space.md, marginBottom: 0 }} testID={`claim-${l.id}`} />}
        </Card>
      ))}
    </PullActions>
  );
}
