import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Button, Field, Small } from '@/ui/kit';
import { usePortalAct } from '@/api/portal';
import { getFlag, setFlag } from '@/native';
import { Details, Pick, Radio, Toggle } from './parts';
import { OWNER_CATS, VISIBILITY, addressWords, licenceWords, money, profileFlags, type Choice, type OwnerChoiceValue, type OwnerDefaults, type ProfileDriver, type RenterProfile } from './pure/format';
import { TAX_MODE_OPTIONS, type TaxMode } from '../../../../../../web/src/features/sales/taxIncluded.ts';
import { INSURER_FEES, feeForDays, rateCents, rateProblem } from '../../../../../../web/src/features/insurers/fees.ts';
import { addonNotes, addonPrice, choiceOf, selectable, type AddonChoice, type AddonOption } from '../../../../../../web/src/features/addons/model.ts';

// The parts of Add a rental the website keeps in their own files, drawn for a phone: SourcedChoice, OwnerChoice,
// TaxModeToggle, ShortNoticeWaiver, AddonPicker, InsurerFeesFields and RenterOnFile (each named with its source below).

/** web/src/features/sales/SourcedChoice.tsx */
export function SourcedChoice({ value, onChange, id, optional }: { value: Choice; onChange: (v: Choice) => void; id: string; optional?: boolean }) {
  return (
    <View testID={`${id}-choice`}>
      <Text style={[type.label, { marginBottom: space.xs }]}>Who found this client?{optional ? ' (optional for an Admin)' : ''}</Text>
      <Small style={{ marginBottom: space.sm }}>Customer service, Fleet and Finance staff earn no sales credit or commission, whichever you choose here. Your help is credited on the booking and on your scorecard.</Small>
      <Radio label="Who found this client?" value={value} onChange={onChange} options={[
        { v: 'sourced', title: 'I sourced this client', body: 'You found this renter yourself. You earn your commission when the rental is completed and paid in full, after an Admin approves it.', testID: 'choice-sourced' },
        { v: 'for_carmacars', title: 'Entered for CarmaCars', body: 'The renter came to CarmaCars (the website, the phone line, a walk-in, a partner). No commission.', testID: 'choice-for_carmacars' }]} />
    </View>
  );
}

/** web/src/features/supply/OwnerChoice.tsx */
export function OwnerChoice({ d, value, onChange, withDeductions = false, testPrefix }: { d: OwnerDefaults | null | undefined; value: OwnerChoiceValue; onChange: (v: OwnerChoiceValue) => void; withDeductions?: boolean; testPrefix: string }) {
  if (!d || (!d.may && !(withDeductions && d.may_deduct))) return null;
  const set = <K extends keyof OwnerChoiceValue>(k: K, x: OwnerChoiceValue[K]) => onChange({ ...value, [k]: x });
  return (
    <View testID={`${testPrefix}-owner`}>
      {d.may ? <>
        <Pick label="What the owner sees" value={value.visibility} onChange={(v) => set('visibility', v)} testID={`${testPrefix}-owner-visibility`}
          options={VISIBILITY.map(([k, l]) => [k, `${l}${k === d.visibility ? ' (the default)' : ''}`])}
          hint="A hidden booking shows to the owner as Booked, with its dates, and the owner's statement includes it. An insurance replacement hidden from the owner, and any booking that does not block the calendar, is not part of the owner's revenue: it stays off their statements and payouts." />
        {value.visibility !== 'shown' ? <Field label="Reason (optional, kept in the history)" value={value.reason} onChangeText={(v) => set('reason', v)} testID={`${testPrefix}-owner-reason`} /> : null}
      </> : null}
      {withDeductions && d.may_deduct ? <Details summary="Owner deductions on this booking (optional)" testID={`${testPrefix}-owner-deductions`}>
        <Small style={{ marginBottom: space.sm }}>Shown to the owner, itemized with the reason, on their statement and in their portal.</Small>
        <Pick label="Booking expense" value={value.exp_category} onChange={(v) => set('exp_category', v)} options={OWNER_CATS} />
        <Field label="Amount ($)" keyboardType="decimal-pad" value={value.exp_amount} onChangeText={(v) => set('exp_amount', v)} testID={`${testPrefix}-owner-expense-amount`} />
        <Field label="Reason the owner reads" value={value.exp_reason} onChangeText={(v) => set('exp_reason', v)} testID={`${testPrefix}-owner-expense-reason`} />
        <Field label="Receipt (number or link, optional)" value={value.exp_receipt} onChangeText={(v) => set('exp_receipt', v)} autoCapitalize="none" />
        <Field label="Revenue Share for this booking (%; empty: the car's terms)" keyboardType="decimal-pad" value={value.share} onChangeText={(v) => set('share', v)} />
        {value.share.trim() ? <Field label="Why (the owner reads it)" value={value.share_reason} onChangeText={(v) => set('share_reason', v)} /> : null}
        {value.share.trim() && d.may_override ? <Toggle label="Above the car's signed terms (an Admin only)" on={value.above} onChange={(v) => set('above', v)} /> : null}
      </Details> : null}
    </View>
  );
}

/** web/src/features/sales/TaxModeToggle.tsx useTaxMode: how this person types amounts, remembered on this phone. */
export function useTaxMode(): [TaxMode, (m: TaxMode) => void] {
  const [mode, setMode] = useState<TaxMode>('before');
  useEffect(() => { void getFlag('amounts-typed').then((v) => { if (v === 'after') setMode('after'); }); }, []);
  const set = useCallback((m: TaxMode) => { setMode(m); void setFlag('amounts-typed', m); }, []);
  return [mode, set];
}
/** web/src/features/sales/TaxModeToggle.tsx */
export function TaxModeToggle({ value, onChange, idPrefix, bps, children }: { value: TaxMode; onChange: (m: TaxMode) => void; idPrefix: string; bps: number | null | undefined; children?: ReactNode }) {
  const rate = bps == null ? null : `${(bps / 100).toLocaleString('en-CA', { maximumFractionDigits: 2 })}%`;
  return (
    <View testID={`${idPrefix}-tax-mode`} style={st.box}>
      <Text style={[type.label, { marginBottom: space.xs }]}>Amounts I type</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="Amounts I type" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {TAX_MODE_OPTIONS.map(([v, l]) => (
          <Pressable key={v} testID={`${idPrefix}-tax-mode-${v}`} accessibilityRole="radio" accessibilityState={{ checked: value === v }} accessibilityLabel={l} onPress={() => onChange(v)}
            style={[st.seg, value === v && { backgroundColor: color.black, borderColor: color.black }]}>
            <Text style={[type.label, { color: value === v ? color.white : color.ink }]}>{l}</Text>
          </Pressable>))}
      </View>
      <Small style={{ marginVertical: space.sm }}>{value === 'after'
        ? `Type what the renter pays for each line, HST${rate ? ` (${rate})` : ''} included: it is worked back to the amount before tax for you. Lines without HST are typed as they are.`
        : 'Type each amount before HST: HST is added for you.'}</Small>
      {children}
    </View>
  );
}

/** web/src/features/sales/ShortNoticeWaiver.tsx */
export function ShortNoticeWaiver({ idPrefix, on, reason, onChange, amount, fmt }: { idPrefix: string; on: boolean; reason: string; onChange: (on: boolean, reason: string) => void;
  amount?: { amount_cents: number; description?: string | null } | null; fmt: (c: number) => string }) {
  const id = `${idPrefix}-waive-sn`;
  return (
    <View testID={id}>
      <Toggle label={`Waive short-notice upcharge${!on && amount && amount.amount_cents > 0 ? ` (${amount.description ?? 'short notice'}: ${fmt(amount.amount_cents)} before tax)` : ''}`} on={on} onChange={(v) => onChange(v, reason)} testID={`${id}-switch`} />
      {on ? <Field label="Why it is waived (required, kept in the history)" value={reason} maxLength={500} onChangeText={(v) => onChange(true, v)} testID={`${id}-reason`}
        placeholder="For example: regular renter, agreed on the phone" help={reason.trim().length < 3 ? 'Type the reason: the waiver is not applied without it.' : undefined} /> : null}
    </View>
  );
}

/** web/src/features/addons/AddonPicker.tsx (staff, compact) */
export function AddonPicker({ options, value, onChange, idPrefix = 'ao', staff = false }: { options: AddonOption[]; value: AddonChoice[]; onChange: (v: AddonChoice[]) => void; idPrefix?: string; staff?: boolean }) {
  const put = (code: string, next: AddonChoice | null) => { const rest = value.filter((c) => c.code !== code); onChange(next && next.quantity > 0 ? [...rest, next] : rest); };
  if (!options.length) return <Small>No add-ons are offered for this car.</Small>;
  return (
    <View testID={`${idPrefix}-addons`}>
      {options.map((o) => {
        const c = choiceOf(value, o.code);
        const can = selectable(o, staff) || !!c;
        const notes = addonNotes(o, staff);
        const hoursOpts = Array.from({ length: 13 }, (_, i) => i + Math.max(1, Math.ceil(o.min_hours ?? 1))).filter((h) => h <= 14);
        const max = (c?.quantity ?? 0) >= o.max_per_booking, none = o.available !== null && o.available !== undefined && !staff && (c?.quantity ?? 0) >= o.available;
        return (
          <View key={o.code} style={[st.addon, c && { borderColor: color.ink }, !can && { opacity: 0.5 }]}>
            {o.max_per_booking > 1 ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <Text style={[type.body, { flex: 1 }]}><Text style={{ fontFamily: font.semi, color: color.ink }}>{o.name}</Text> <Text style={{ color: color.muted }}>{addonPrice(o)}</Text></Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`Fewer: ${o.name}`} accessibilityState={{ disabled: !c }} disabled={!c} onPress={() => put(o.code, c ? { ...c, quantity: c.quantity - 1 } : null)} style={st.qty}><Text style={type.h3}>{'−'}</Text></Pressable>
                <Text testID={`${idPrefix}-${o.code}-count`} style={[type.h3, { minWidth: 20, textAlign: 'center' }]}>{c?.quantity ?? 0}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`More: ${o.name}`} accessibilityHint={!can ? 'Not available for these dates' : max ? 'That is the most for one booking' : none ? 'None left for these dates' : undefined}
                  accessibilityState={{ disabled: !can || max || none }} disabled={!can || max || none} onPress={() => put(o.code, { code: o.code, quantity: (c?.quantity ?? 0) + 1, hours: null })} style={st.qty}><Text style={type.h3}>+</Text></Pressable>
              </View>
            ) : (
              <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: !!c, disabled: !can }} accessibilityLabel={`${o.name}, ${addonPrice(o)}`} disabled={!can}
                onPress={() => put(o.code, !c ? { code: o.code, quantity: 1, hours: o.pricing_unit === 'per_hour' ? (o.min_hours ?? 1) : null } : null)} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', minHeight: TOUCH }}>
                <View style={[st.tick, c && { backgroundColor: color.red, borderColor: color.red }]}>{c ? <Text style={{ color: color.white, fontFamily: font.displayHeavy }}>{'✓'}</Text> : null}</View>
                <Text style={[type.body, { flex: 1 }]}><Text style={{ fontFamily: font.semi, color: color.ink }}>{o.name}</Text> <Text style={{ color: color.muted }}>{addonPrice(o)}</Text></Text>
              </Pressable>)}
            {notes.length > 0 ? <Small>{notes.join(' · ')}</Small> : null}
            {c && o.pricing_unit === 'per_hour' ? <Pick label="Hours" value={String(c.hours ?? o.min_hours ?? 1)} onChange={(v) => put(o.code, { ...c, hours: Number(v) })} options={hoursOpts.map((h) => [String(h), `${h} hours`])} /> : null}
          </View>);
      })}
    </View>
  );
}

/** web/src/features/insurers/InsurerFeesFields.tsx */
export function InsurerFeesFields({ idPrefix, value, onChange, days }: { idPrefix: string; value: Record<string, string>; onChange: (code: string, dollars: string) => void; days: number }) {
  const fmt = (c: number) => money(c, { cents: true });
  return (
    <View testID={`${idPrefix}-insurer-fees`} style={{ marginBottom: space.md }}>
      <Text style={[type.label, { marginBottom: space.xs }]}>Charges to the insurer (rate a day, before HST)</Text>
      <Small style={{ marginBottom: space.sm }}>Only what the insurer authorized. Each is the rate times the rental days, plus HST, and prints in its box on Blind Spot&apos;s agreement. Leave empty for none.</Small>
      {INSURER_FEES.map((f) => {
        const v = value[f.code] ?? '';
        const bad = rateProblem(v);
        return <Field key={f.code} label={`${f.label} ($ a day)`} keyboardType="decimal-pad" value={v} placeholder="0.00" onChangeText={(x) => onChange(f.code, x)} testID={`${idPrefix}-fee-${f.code}`}
          error={bad} help={feeForDays(rateCents(v), days, fmt) || undefined} />;
      })}
    </View>
  );
}

const todayIso = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
/** web/src/features/booking/RenterOnFile.tsx: what is on file for the renter picked, with what is out of date. */
export function RenterOnFile({ renterId, returnIso, onDrivers, testId = 'renter-on-file' }: { renterId: string | null; returnIso?: string | null; onDrivers?: (d: ProfileDriver[]) => void; testId?: string }) {
  const act = usePortalAct();
  const [p, setP] = useState<RenterProfile | null>(null);
  useEffect(() => {
    let live = true;
    if (!renterId) { setP(null); return () => { live = false; }; }
    void act<RenterProfile>('fn', 'trips.offersRead', { what: 'renter_profile_fill', p: { renter: renterId } }).then((r) => { if (live) setP(r.ok ? r.data : null); }).catch(() => undefined);
    return () => { live = false; };
  }, [renterId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p || p.renter_id !== renterId) return null;
  const flags = profileFlags(p, { todayIso: todayIso(), returnIso: returnIso?.slice(0, 10) || null, staff: true });
  if (!p.licence && !p.address && !p.drivers.length) return null;
  return (
    <View testID={testId} style={{ gap: space.xs, marginBottom: space.md }}>
      {p.licence ? <Small>Licence on file: {licenceWords(p.licence, true)}</Small> : null}
      {p.address ? <Small>Home address: {addressWords(p.address)}</Small> : null}
      {p.drivers.length > 0 ? <View><Small>Drivers named before: {p.drivers.map((x) => x.full_name).join(', ')}</Small>
        {onDrivers ? <Button label="Add them" variant="outline" onPress={() => onDrivers(p.drivers)} testID={`${testId}-drivers`} /> : null}</View> : null}
      {flags.map((f) => <Text key={f.key} testID={`${testId}-stale-${f.key}`} style={[type.small, { color: color.red }]}>{f.message}</Text>)}
    </View>
  );
}

const st = StyleSheet.create({
  box: { borderWidth: 1, borderColor: color.line, borderRadius: radius.md, padding: space.md, marginBottom: space.md },
  seg: { minHeight: TOUCH, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.line, alignItems: 'center', justifyContent: 'center' },
  addon: { borderWidth: 1, borderColor: color.line, borderRadius: radius.md, padding: space.sm, marginBottom: space.sm, gap: 2 },
  qty: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, borderWidth: 1.5, borderColor: color.ink, alignItems: 'center', justifyContent: 'center' },
  tick: { width: 26, height: 26, borderRadius: 7, borderWidth: 2, borderColor: color.muted, alignItems: 'center', justifyContent: 'center' }
});
