import { useState } from 'react';
import { Text, View } from 'react-native';
import { useAct, useApp } from '@/app-state';
import { API_URL, fileBlob, photoProblem, takePhoto } from '@/native';
import { cardName, coverageLimitLines, searchCards, type CardProductCheck, type CardRow, type RenterCoverage, type VerifyView } from '@/logic/renter/shared';
import { color, font, radius, space, type } from '@/theme';
import { Appear, Button, Check, Field, Notice, P, Pair, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { Say } from '@/ui/account/parts';
import { InsurerSelect } from './booking';
import { Section } from './parts';
import { forgetTrip } from './load';

// The verify page's parts the camera steps do not cover (the site's verify/page.tsx): the licence read to confirm
// (LicenceReadConfirm), "Before pickup" with its progress bar, and the coverage for damage to the car (CoverageSection
// with its CardPicker). Every write is the site's own server action through the mobile API.

export function LicenceConfirm({ number, d, onChange, onDone }: { number: string; d: VerifyView['confirm'][number]; onChange?: () => void; onDone: () => void }) {
  const { api } = useApp();
  const a = useAct();
  return (
    <Section title={d.title} testID="licence-read-confirm">
      <Small style={{ marginBottom: space.sm }}>We read these from the licence photo. Check them.</Small>
      {d.rows.map(([k, v]) => <Pair key={k} k={k} v={v} />)}
      {a.error ? <Notice tone="bad">{a.error}</Notice> : null}
      <Button label="These are right" busy={!!a.busy} onPress={() => void a.act('ok', () => api.call('renter.licenceConfirm', { params: { number, id: d.driver_id } })).then((r) => { if (r.ok) { forgetTrip(); onDone(); } })} testID="lr-confirm" />
      {onChange ? <Button label="Change them" variant="ghost" onPress={onChange} testID="lr-change" /> : null}
    </Section>
  );
}

/** "Before pickup": how far along the checklist is, the bar filling to it (r36 ChecklistProgress), then the steps. */
export function Readiness({ r }: { r: NonNullable<VerifyView['ready']> }) {
  const p = r.total ? r.done / r.total : 0;
  return (
    <Section title="Before pickup" testID="readiness">
      <View testID="readiness-progress" accessibilityRole="progressbar" accessibilityLabel="Before pickup" accessibilityValue={{ min: 0, max: r.total, now: r.done, text: `${r.done} of ${r.total} done` }}>
        <View style={{ height: 8, borderRadius: radius.pill, backgroundColor: color.track, overflow: 'hidden' }}>
          <Appear><View style={{ width: `${Math.round(p * 100)}%`, height: 8, backgroundColor: r.done >= r.total ? color.ok : color.red }} /></Appear>
        </View>
        <Small style={{ marginTop: space.xs }}>{r.done >= r.total ? 'All done' : `${r.done} of ${r.total} done`}</Small>
      </View>
      {r.steps.map((x, i) => (
        <View key={x.key} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start', marginTop: space.sm }} accessibilityLabel={`${x.text}, ${x.done ? 'done' : 'to do'}`}>
          <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: x.done ? color.ok : color.line, backgroundColor: x.done ? color.ok : color.white, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={[type.label, { color: x.done ? color.white : color.muted }]}>{x.done ? '✓' : i + 1}</Text>
          </View>
          <Text style={[type.body, { flex: 1, color: x.done ? color.muted : color.ink }]}>{x.text}</Text>
        </View>))}
    </Section>
  );
}

const OPCF_PAGES: Array<[string, string, string]> = [
  ['pink_slip', 'Pink slip', 'Your liability insurance card (the pink slip), with the policy number and dates.'],
  ['endorsement', 'OPCF 27 endorsement page', 'The page of your policy that lists the OPCF 27 endorsement (Liability for Damage to Non-Owned Automobiles).']];

/** A photo of a coverage page to the site's private storage, then confirmed with its details (the site's UploadCard). */
function useProof(number: string) {
  const { api } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const send = async (key: string, details: Record<string, string>, library: boolean): Promise<boolean> => {
    setErr(null);
    const shot = await takePhoto({ library });
    if (!shot.ok) { setErr(photoProblem(shot)); return false; }
    setBusy(key);
    try {
      const blob = await fileBlob(shot.shot.uri);
      const slot = await api.call('trip.upload', { params: { number }, body: { kind: 'coverage_proof', driverId: undefined, contentType: 'image/jpeg', size: blob.size } });
      if (!slot.ok) { setErr(slot.message); return false; }
      const url = slot.data.url.startsWith('/') ? `${API_URL}${slot.data.url}` : slot.data.url;
      const put = await fetch(url, { method: 'PUT', headers: { ...slot.data.headers, 'content-type': 'image/jpeg' }, body: blob });
      if (!put.ok) { setErr('The photo did not upload. Check your connection and try again.'); return false; }
      const done = await api.call('upload.confirm', { body: { ticket: slot.data.ticket, details } });
      if (!done.ok) { setErr(done.message); return false; }
      forgetTrip();
      return true;
    } catch { setErr('The photo did not upload. Check your connection and try again.'); return false; } finally { setBusy(null); }
  };
  return { busy, err, send };
}

export function Coverage({ number, v, onDone, onChange }: { number: string; v: VerifyView; onDone: () => void; onChange: () => void }) {
  const c = v.coverage as RenterCoverage;
  const up = useProof(number);
  const [d, setD] = useState({ insurer_name: c.proof?.insurer_name ?? '', policy_number: c.proof?.policy_number ?? '', policy_expiry: c.proof?.policy_expiry ?? '' });
  const p = c.proof && c.proof.option === c.option ? c.proof : null;
  const pages = p?.pages ?? [];
  const needs = c.needs ?? [];
  const missing = c.opcf27_missing ?? [];
  const sent = (k: string) => pages.some((x) => x.status !== 'rejected' && c.page_kinds?.[x.id] === k);
  const details1Ok = !!(d.insurer_name.trim() && d.policy_number.trim() && d.policy_expiry && d.policy_expiry >= c.min_policy_expiry);
  const upload = (k: string, details: Record<string, string>, library: boolean) => void up.send(k, details, library).then((ok) => { if (ok) onDone(); });
  return (
    <View testID="coverage-section">
      <P><Text style={{ fontFamily: font.semi }}>{c.option_label}</Text>{c.confirmed ? <Text testID="coverage-confirmed"> · confirmed</Text> : null}</P>
      {c.confirmed ? <Small>Your coverage is confirmed for this rental.</Small> : null}
      {v.switched ? <View testID="coverage-switched"><Small>{v.switched}</Small></View> : null}
      {!c.confirmed && p?.status === 'rejected' && p.rejection_reason ? <Notice tone="bad" title="We could not accept it">{`${p.rejection_reason}${c.option === 1 ? ' Look at the examples below: send the pink slip and the OPCF 27 page again, each one clear and complete.' : ''}`}</Notice> : null}

      {c.option === 1 && !c.confirmed ? (<View>
        <Small style={{ marginBottom: space.sm }}>{`Send two pages of your own auto policy: the pink slip (your liability insurance card) and the OPCF 27 endorsement page, each a PDF or a photo. The policy must still be active after your return on ${v.return_text}. Our team checks them before pickup.`}</Small>
        <InsurerSelect value={d.insurer_name} onChange={(x) => setD({ ...d, insurer_name: x })} testID="coverage-insurer" />
        <Field label="Policy number" maxLength={60} value={d.policy_number} onChangeText={(x) => setD({ ...d, policy_number: x })} />
        <WhenField label="Policy expiry" mode="date" min={c.min_policy_expiry} value={d.policy_expiry} onChange={(x) => setD({ ...d, policy_expiry: x })}
          error={d.policy_expiry && d.policy_expiry < c.min_policy_expiry ? 'The policy must still be active after your return date.' : null} />
        {pages.length ? <View testID="coverage-pages"><Small>{`${pages.length} ${pages.length === 1 ? 'page' : 'pages'} sent${p?.status === 'submitted' ? ', in review' : ''}.`}</Small></View> : null}
        {needs.length || missing.length ? <Say tone="warn" testID="coverage-opcf-missing">{`Still needed: ${needs.length ? needs.map((n) => n.label).join(' and ') : missing.join(' and ')}.${c.opcf27_before_payment !== false && c.booking_status === 'pending_payment' ? ' Your booking is paid and confirmed once both are sent.' : ''}`}</Say> : null}
        {pages.length >= c.max_pages && needs.some((n) => n.page_kind) ? <Say tone="warn" testID="coverage-pages-full">You sent the most pages one proof can have. Put the pages in one PDF and message us, and we add it for you.</Say> : null}
        {pages.length < c.max_pages ? (details1Ok ? OPCF_PAGES.map(([k, title, hint]) => (
          <View key={k} style={{ borderWidth: 1, borderColor: color.line, borderRadius: radius.md, padding: space.md, marginBottom: space.sm }} testID={`cov-${k}`}>
            <Text style={type.h3}>{sent(k) ? `${title}: sent (add another page)` : needs.some((n) => n.page_kind === k) ? `${title}: still needed` : title}</Text>
            <Small>{hint}</Small>
            <Button label="Open the camera" busy={up.busy === k} onPress={() => upload(k, { ...d, coverage_option: '1', page_kind: k }, false)} />
            <Button label="Choose a photo instead" variant="ghost" onPress={() => upload(k, { ...d, coverage_option: '1', page_kind: k }, true)} />
          </View>)) : <Small style={{ color: color.muted }}>Enter the insurer, the policy number and the expiry to send the pink slip and the OPCF 27 endorsement page.</Small>) : null}
      </View>) : null}

      {c.option === 2 && !c.confirmed ? (<View>
        {!c.card.eligible && c.card.message ? <Notice tone="bad">{c.card.message}</Notice> : null}
        <Small style={{ color: color.muted, marginBottom: space.sm }}>Not sure your card covers this car? See which cards include rental car coverage and their car value limits, then confirm with your card issuer.</Small>
        {c.card.eligible ? <View testID="coverage-card"><Small>{`Paid with the ${c.card.brand ? c.card.brand.toUpperCase() : 'card'} credit card ending ${c.card.last4}, in your name.`}</Small></View> : null}
        {c.card.eligible && !p?.renter_confirmed_at ? <CardPicker number={number} cards={v.cards as CardRow[]} c={c} onDone={onDone} /> : null}
        {p?.renter_confirmed_at ? <View testID="coverage-card-confirmed"><Small>{`You confirmed your card's coverage${c.card_pick?.label ? ` (${c.card_pick.label})` : ''}. Our team checks it before pickup.`}</Small></View> : null}
        {p?.renter_confirmed_at && c.card_pick?.check.result === 'not_covered' ? <Notice tone="bad" title="Your card no longer covers this car">{c.card_pick.check.message}</Notice> : null}
        {c.card.eligible ? (<View style={{ borderWidth: 1, borderColor: color.line, borderRadius: radius.md, padding: space.md, marginTop: space.sm }}>
          <Text style={type.h3}>Card benefit document (optional)</Text>
          <Small>It helps our check: the page of your card's benefits that covers rental cars.</Small>
          <Button label="Open the camera" variant="outline" busy={up.busy === 'benefit'} onPress={() => upload('benefit', { coverage_option: '2' }, false)} />
          <Button label="Choose a photo instead" variant="ghost" onPress={() => upload('benefit', { coverage_option: '2' }, true)} />
        </View>) : null}
      </View>) : null}

      {c.option === 4 ? <View testID="coverage-included"><Small>Insurance is included with this car: no personal auto policy is needed and there is nothing to send.</Small></View> : null}
      {c.option === 3 ? <Small>{c.confirmed ? 'The CarmaCars Protection Plan is active for this rental.' : 'You chose the CarmaCars Protection Plan. We send you its terms before pickup.'}</Small> : null}
      {up.err ? <Notice tone="bad">{up.err}</Notice> : null}
      {c.can_change && !c.confirmed ? <Button label="Change my protection" variant="ghost" onPress={onChange} testID="coverage-change-link" /> : null}
    </View>
  );
}

/** Coverage option 2 (1400): find the card, see at once whether it covers this car, then tick and confirm. */
function CardPicker({ number, cards, c, onDone }: { number: string; cards: CardRow[]; c: RenterCoverage; onDone: () => void }) {
  const { api } = useApp();
  const pick = c.card_pick ?? null;
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<{ id: string | null; label: string } | null>(pick ? { id: pick.card_id, label: pick.label ?? '' } : null);
  const [other, setOther] = useState(pick?.card_other ?? '');
  const [notListed, setNotListed] = useState(!!pick?.card_other);
  const [check, setCheck] = useState<CardProductCheck | null>(pick?.check ?? null);
  const [tick, setTick] = useState(false);
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState('');
  const found = searchCards(cards.filter((x) => x.country === 'CA'), q, 8);
  const call = async (body: { op: 'preview' | 'confirm' | 'plan'; card?: string; other?: string; ticked?: boolean; note?: string }) => {
    setPending(true);
    const r = await api.call('renter.cardCheck', { params: { number }, body: { op: body.op, card: body.card, other: body.other, ticked: body.ticked, note: body.note } });
    setPending(false);
    return r;
  };
  const choose = async (x: { id: string | null; label: string }) => {
    setChosen(x); setMsg(''); setCheck(null);
    const r = await call({ op: 'preview', card: x.id ?? undefined });
    if (r.ok) setCheck(r.data as unknown as CardProductCheck); else setMsg(r.message || 'Something went wrong.');
  };
  const refused = check?.result === 'not_covered';
  const ready = !!chosen && (!!chosen.id || !!other.trim()) && !refused && !pending;
  const why = !tick ? 'Tick the box first' : !chosen ? 'Choose your credit card first' : refused ? 'This card does not include the coverage: choose another card' : pending ? 'Wait for the card check to finish' : 'Type the name of your card first';
  return (
    <View testID="card-picker">
      <Field label="Which credit card is it?" value={q} placeholder="Search: bank and card, for example TD Aeroplan" autoComplete="off" onChangeText={setQ} testID="card-picker-search"
        help="Pick the exact card. We check its rental car coverage against this car and these dates." />
      {!notListed ? (<View testID="card-picker-list" style={{ gap: space.xs, marginBottom: space.sm }}>
        {found.map((x) => <Button key={x.id} label={cardName(x)} variant={chosen?.id === x.id ? 'primary' : 'ghost'} disabled={pending} onPress={() => void choose({ id: x.id, label: cardName(x) })} testID="card-picker-option" />)}
        {!found.length ? <Small style={{ color: color.muted }}>No card matches. Try fewer words, or say your card is not listed.</Small> : null}
      </View>) : null}
      <Check label="My card is not on the list" on={notListed} onChange={(on) => { setNotListed(on); setChosen(on ? { id: null, label: other } : null); setCheck(null); }} testID="card-picker-not-listed" />
      {notListed ? <Field label="The card's bank and name" value={other} maxLength={120} onChangeText={(x) => { setOther(x); setChosen({ id: null, label: x }); }}
        onBlur={() => { if (other.trim()) void choose({ id: null, label: other.trim() }); }} testID="card-picker-other" /> : null}
      {pending ? <Small style={{ color: color.muted }}>Checking the card against this car…</Small> : null}
      {check ? (
        <Say tone={check.result === 'covered' ? 'ok' : check.result === 'review' ? 'warn' : 'bad'} testID="card-picker-result">
          <Text style={[type.body, { fontFamily: font.semi }]}>{check.result === 'covered' ? 'This card covers this car' : check.result === 'review' ? 'Our team checks this card' : 'This card does not cover this car'}</Text>
          <Text style={type.body}>{check.message}</Text>
          {coverageLimitLines(check).map((l) => <Text key={l} style={type.small}>{l}</Text>)}
        </Say>) : null}
      {refused || check?.result === 'review' ? (<View testID="card-picker-other-options">
        <Small>{`${refused ? 'Your card does not qualify. ' : ''}You can get the CarmaCars Protection Plan instead, or switch to OPCF 27 on your own auto policy with the buttons below.`}</Small>
        <Button label="Ask for the Protection Plan" variant="outline" disabled={pending} testID="card-picker-protection-plan"
          onPress={() => void call({ op: 'plan', note: check ? `Card check: ${check.result}. ${check.message}` : '' }).then((r) => { setMsg(r.ok ? 'Thanks. We added the Protection Plan request. Our team confirms it.' : (r.message || 'Something went wrong.')); if (r.ok) onDone(); })} />
      </View>) : null}
      {chosen && !refused ? (<View>
        <Check label={`My ${chosen.label || 'credit card'} includes rental car coverage for a ${c.vehicle_class ?? 'car of this class'} for ${c.rental_days} ${c.rental_days === 1 ? 'day' : 'days'}, and I will claim on it if the car is damaged.`}
          on={tick} onChange={setTick} testID="coverage-card-tick" />
        <Button label={pending ? 'Saving' : 'Confirm my card’s coverage'} disabled={!tick || !ready} hint={!tick || !ready ? why : undefined} testID="coverage-card-confirm"
          onPress={() => void call({ op: 'confirm', card: chosen.id ?? undefined, other: chosen.id ? undefined : other, ticked: tick }).then((r) => { setMsg(r.ok ? 'Thanks. Our team checks it before pickup.' : (r.message || 'Something went wrong.')); if (r.ok) onDone(); })} />
      </View>) : null}
      {msg ? <View testID="card-picker-msg"><Small>{msg}</Small></View> : null}
    </View>
  );
}
