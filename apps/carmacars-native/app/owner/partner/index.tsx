import { stop } from '@/logic/stop';
import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useApp } from '@/app-state';
import { money, when } from '@/logic/format';
import { type } from '@/theme';
import { Badge, Button, Card, H2, Pair, Screen, Small } from '@/ui/kit';
import { Tabs } from '@/ui/owner-money';
import { Kicker, LoadFailed, Loading, PackageSign, forgetSigned, useOpenDoc, useOwnerApi, useOwnerLoad, type SignBox } from '@/ui/owner-docs';
import { AgreementFile, AvailabilityWay, BlockDays, FileRemove, P, PolicySend, PriceAsk, Unblock, VinList } from '@/ui/partner';
import { availabilityWords, blockNoteOf, lastBlockedDay, ruleLines, type PartnerRules } from '../../../../../web/src/features/partner-portal/rules.ts';
import { SortedList } from '@/ui/sorted-list';
import { newestFirst } from '../../../../../web/src/lib/sort.ts';

// The partner desk (web app/owner/partner/page.tsx, REQ-989): cars and prices, availability, agreements, rules and insurance.
type Tab = 'cars' | 'availability' | 'agreements' | 'files' | 'rules';
type DeskFile = { id: string; kind: 'vin_list' | 'agreement'; title: string | null; vin_count: number | null; matched: number | null; document_id: string | null; created_at: string };
type Desk = {
  partner: { partner_number: string; business_name: string }; warn_days: number; viewing: boolean;
  cars: Array<{ id: string; name: string; review: string; listed: boolean; base_cents: number | null; multi_day_cents: number | null; long_term_cents: number | null; pending: { id: string; base_cents: number } | null; rules: PartnerRules | null }>;
  requests: Array<{ id: string; vehicle: string; base_cents: number; status: string; decision_note: string | null; created_at: string }>;
  blocks: Array<{ id: string; vehicle: string; starts_at: string; ends_at: string | null; note: string | null; mine: boolean }>;
  /** REQ-1236 */ files: DeskFile[]; availability_method: { method: string; detail: string | null } | null;
  rules: PartnerRules | null;
  policies: Array<{ id: string; vehicle: string | null; insurer: string; policy_number: string; holder: string; ends_on: string; verified: boolean; state: string; covers_renters: boolean }>;
  agreements: Array<{ id: string; booking_number: string; vehicle: string; pickup_at: string; return_at: string; title: string; renter_signed_at: string | null; partner_signed_at: string | null;
    partner_signer_name: string | null; document_id: string | null; document_sha256: string; can_sign: boolean; sign: SignBox | null }>;
};
const STATE: Record<string, string> = { current: 'Current', expiring: 'Ends soon', expired: 'Ended' };
const day = (x: string | null) => (x ? when(x, false) : 'further notice');

export default function PartnerDesk() {
  const { tab: asked } = useLocalSearchParams<{ tab?: string }>();
  const router = useRouter();
  const { open } = useApp();
  const call = useOwnerApi();
  const doc = useOpenDoc();
  const q = useOwnerLoad<Desk>('owner.partnerDesk', 'owner.partnerDesk');
  if (q.loading) return <Loading label="Opening your partner desk" />;
  if (!q.data) return <LoadFailed error={q.error} code={q.code} onRetry={q.reload} />;
  const d = q.data;
  const tabs: Array<{ key: Tab; label: string }> = [{ key: 'cars', label: P.tabs.cars }, { key: 'availability', label: P.tabs.availability }, { key: 'agreements', label: P.tabs.agreements }, { key: 'files', label: P.tabs.files }, { key: 'rules', label: P.tabs.rules }];
  const tab: Tab = tabs.find((t) => t.key === asked)?.key ?? 'cars';
  const approved = d.cars.filter((c) => c.review === 'approved').map((c) => ({ id: c.id, name: c.name }));
  const ro = d.viewing;
  const files = (kind: DeskFile['kind']) => newestFirst((d.files ?? []).filter((f) => f.kind === kind), 'created_at');
  return (
    <Screen grouped onRefresh={q.reload} refreshing={q.refreshing} testID="partner-desk">
      <Stack.Screen options={{ title: P.title }} />
      <Kicker>{`Partner portal · ${d.partner.partner_number}`}</Kicker>
      <Small style={{ marginBottom: 12 }}>{P.lead}</Small>
      {!ro ? <Button label={P.addCar} onPress={() => open('/owner/partner/add')} testID="partner-add-car" /> : null}
      <Tabs tabs={tabs} current={tab} counts={{ agreements: d.agreements.filter((a) => a.can_sign).length }} onChange={(k) => router.setParams({ tab: k })} />

      {tab === 'cars' ? <View testID="partner-cars">
        {d.cars.length === 0 ? <Small>No cars yet. Add your first car.</Small> : null}
        {d.cars.map((c) => (
          <Card key={c.id} testID="partner-car">
            <Text style={type.h3}>{c.name}</Text>
            <Badge label={`${P.review[c.review] ?? c.review}${c.listed ? ' · listed' : ''}`} tone="muted" />
            <Pair k="Your rate a day" v={c.base_cents != null ? money(c.base_cents) : 'not set'} />
            {c.multi_day_cents != null ? <Pair k="3 days or more" v={money(c.multi_day_cents)} /> : null}
            {c.long_term_cents != null ? <Pair k="A week or more" v={money(c.long_term_cents)} /> : null}
            {c.pending ? <Small>{`Asked: ${money(c.pending.base_cents)} a day, waiting for CarmaCars.`}</Small> : null}
            {!ro && c.review !== 'retired' ? <PriceAsk vehicleId={c.id} pendingId={c.pending?.id ?? null} onDone={q.reload} /> : null}
          </Card>
        ))}
        {d.requests.length ? <Card><H2 style={{ marginTop: 0 }}>Price requests</H2>
          <SortedList list="owner-partner-requests" rows={d.requests}>{(r) => <Small key={r.id}>{`${r.vehicle}: ${money(r.base_cents)} a day, ${P.priceStatus[r.status] ?? r.status}${r.decision_note ? ` (${r.decision_note})` : ''}, ${when(r.created_at, false)}`}</Small>}</SortedList></Card> : null}
      </View> : null}

      {tab === 'availability' ? <View testID="partner-availability">
        {!ro ? <Card><H2 style={{ marginTop: 0 }}>Block days</H2><BlockDays cars={approved} onDone={q.reload} /></Card> : null}
        <Card><H2 style={{ marginTop: 0 }}>Days not available</H2>
          {d.blocks.length === 0 ? <Small>None.</Small> : d.blocks.map((b) => <View key={b.id} style={{ marginBottom: 8 }}>
            <Small>{`${b.vehicle}: ${day(b.starts_at)} to ${b.ends_at ? day(lastBlockedDay(b.ends_at)) : 'further notice'}${blockNoteOf(b)}${b.mine ? '' : ', set by CarmaCars'}`}</Small>
            {b.mine && !ro ? <Unblock id={b.id} onDone={q.reload} /> : null}</View>)}</Card>
      </View> : null}

      {tab === 'agreements' ? <View testID="partner-agreements">
        <Button label="Send your own PDF to sign" variant="outline" onPress={() => open('/owner/send-to-sign')} testID="partner-send-to-sign" />
        {d.agreements.length === 0 ? <Small>No booking agreements yet.</Small> : null}
        <SortedList list="owner-partner-agreements" rows={d.agreements}>{(a) => (
          <Card key={a.id} testID="partner-agreement-row">
            <Text style={type.h3}>{`${a.booking_number}: ${a.vehicle}`}</Text>
            <Small>{`${when(a.pickup_at)} to ${stop(when(a.return_at))} ${a.renter_signed_at ? `Renter signed ${stop(when(a.renter_signed_at))}` : 'The renter has not signed yet.'}${a.partner_signed_at ? ` You signed ${when(a.partner_signed_at)}${a.partner_signer_name ? ` (${a.partner_signer_name})` : ''}.` : ''}`}</Small>
            {a.document_id ? <Button label="Read the agreement" variant="outline" busy={doc.busy !== null} onPress={() => void doc.open(a.document_id!)} /> : null}
            {a.sign ? <>
              <Small style={{ marginVertical: 8 }}>{P.signNote}</Small>
              <PackageSign box={a.sign} onSign={(input) => call('owner.partnerSign', { body: { id: a.id, sha: a.document_sha256, title: a.title, input } })} onSigned={() => { forgetSigned(); q.reload(); }} testID="partner-booking-sign" />
            </> : null}
          </Card>
        )}</SortedList>
      </View> : null}

      {tab === 'files' ? <View testID="partner-files">
        <Card><H2 style={{ marginTop: 0 }}>How you keep track of availability</H2>
          {ro ? <Small>{availabilityWords(d.availability_method?.method)}</Small> : <AvailabilityWay method={d.availability_method?.method ?? null} detail={d.availability_method?.detail ?? null} onDone={q.reload} />}</Card>
        <Card><H2 style={{ marginTop: 0 }}>Your VIN list</H2>
          {files('vin_list').map((f) => <View key={f.id} style={{ marginBottom: 8 }}>
            <Small>{`${f.vin_count} VIN${f.vin_count === 1 ? '' : 's'}, sent ${when(f.created_at, false)}. ${f.matched ?? 0} ${f.matched === 1 ? 'is a car' : 'are cars'} on your page.`}</Small>
            {!ro ? <FileRemove id={f.id} onDone={q.reload} /> : null}</View>)}
          {!ro ? <VinList onDone={q.reload} /> : null}</Card>
        <Card><H2 style={{ marginTop: 0 }}>Your rental agreements</H2>
          {files('agreement').map((f) => <View key={f.id} style={{ marginBottom: 8 }}>
            <Small>{`${f.title ?? 'Rental agreement'}, sent ${when(f.created_at)}`}</Small>
            {f.document_id ? <Button label="Open" variant="outline" busy={doc.busy !== null} onPress={() => void doc.open(f.document_id!)} /> : null}
            {!ro ? <FileRemove id={f.id} onDone={q.reload} /> : null}</View>)}
          {!ro ? <AgreementFile onDone={q.reload} /> : null}</Card>
      </View> : null}

      {tab === 'rules' ? <View testID="partner-rules">
        <Card><H2 style={{ marginTop: 0 }}>Your rules for renters</H2>
          {ruleLines(d.rules).length === 0 ? <Small>None set. Call us to set a minimum age, deposit, kilometres, area, documents or cancellation terms.</Small>
            : ruleLines(d.rules).map(([k, v]) => <Pair key={k} k={k} v={v} />)}
          {d.cars.filter((c) => ruleLines(c.rules).length).map((c) => <Small key={c.id}>{`${c.name}: ${ruleLines(c.rules).map(([k, v]) => `${k} ${v}`).join('; ')}`}</Small>)}
          <Small>They show on the renter&apos;s page only for your cars, and only the rules that apply.</Small></Card>
        <Card testID="partner-policies"><H2 style={{ marginTop: 0 }}>Insurance</H2>
          {d.policies.length === 0 ? <Small>No policy on file.</Small> : newestFirst(d.policies, 'ends_on').map((p) => <Small key={p.id}>{`${p.insurer} ${p.policy_number}, ${p.vehicle ?? 'every car'}, held by ${p.holder}, ends ${when(p.ends_on, false)}: ${STATE[p.state] ?? p.state}${p.verified ? ', verified' : ', waiting for our check'}${p.covers_renters ? ', covers renters' : ''}`}</Small>)}
          <Small>{`We warn you ${d.warn_days} days before a policy ends.`}</Small></Card>
        {!ro ? <Card><H2 style={{ marginTop: 0 }}>Send a policy</H2><PolicySend cars={d.cars.filter((c) => c.review !== 'retired').map((c) => ({ id: c.id, name: c.name }))} onDone={q.reload} /></Card> : null}
      </View> : null}
    </Screen>
  );
}
