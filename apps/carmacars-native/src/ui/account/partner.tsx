import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useApp } from '@/app-state';
import { chipTone, formatPhone, PARTNER_BANK_WORDS as W, PARTNER_CONTACT_WORDS as CW, type AccPartner, type PartnerBankInput, type PartnerContactInput } from '@/logic/account/shared';
import { color, font, radius, space, type } from '@/theme';
import { Appear, Button, Field, Small } from '@/ui/kit';
import { Say } from '@/ui/account/parts';

// A referral partner's own page (web app/partners/portal/[id]/[key]): the dark totals band (the portals' NowPanel), the
// referral and invoice rows as cards with their chips, and the bank account form (web features/referral/PartnerBank.tsx).

/** The portals' Now panel (web features/portal-nav/NowPanel.tsx): black with the red glow at the top right, the kicker, the
 *  headline in the display face, one line, then the facts two to a row. */
export function NowBand({ kicker, headline, detail, facts, testID }: { kicker: string; headline: string; detail: string; facts: Array<{ key: string; label: string; value: string }>; testID?: string }) {
  return (
    <Appear><View style={s.now} testID={testID}>
      <Svg style={StyleSheet.absoluteFill} viewBox="0 0 100 100" preserveAspectRatio="none" pointerEvents="none">
        <Defs><RadialGradient id="nowGlow" cx="100" cy="0" rx="90" ry="140" fx="100" fy="0" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor={color.red} stopOpacity={0.34} /><Stop offset="0.62" stopColor={color.red} stopOpacity={0} />
        </RadialGradient></Defs>
        <Rect x="0" y="0" width="100" height="100" fill="url(#nowGlow)" />
      </Svg>
      <Text style={s.kicker}>{kicker}</Text>
      <Text accessibilityRole="header" style={s.title}>{headline}</Text>
      <Text style={s.detail}>{detail}</Text>
      <View style={s.facts}>
        {facts.map((f) => (
          <View key={f.key} style={s.fact}>
            <Text style={s.factLabel}>{f.label}</Text>
            <Text style={s.factValue} numberOfLines={1} adjustsFontSizeToFit>{f.value}</Text>
          </View>))}
      </View>
    </View></Appear>
  );
}

/** The chip of a row (rp-chip): paid black, nothing earned dashed, else waiting. */
export function RpChip({ status, label }: { status: string; label: string }) {
  const tone = chipTone(status);
  return <Text style={[s.chip, tone === 'paid' ? s.chipPaid : tone === 'none' ? s.chipNone : s.chipWait]}>{label}</Text>;
}

/** One row (rp__row): the name or number, the amount on the right, the line under it. */
export function RpRow({ title, amount, meta, onPress }: { title: string; amount: string; meta: React.ReactNode; onPress?: () => void }) {
  return (
    <View style={s.row}>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={[s.rowTitle, onPress && { color: color.red, textDecorationLine: 'underline' }]} onPress={onPress} accessibilityRole={onPress ? 'link' : undefined}>{title}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>{meta}</View>
      </View>
      <Text style={s.amt}>{amount}</Text>
    </View>
  );
}

const EMPTY: PartnerBankInput = { holder: '', institution_no: '', transit_no: '', account_no: '' };
/** Where we pay you: the account on file by its last 4 digits, or the form. The full number is sent once and never kept on the phone. */
export function PartnerBankForm({ id, k, view }: { id: string; k: string; view: AccPartner['bank'] }) {
  const { api } = useApp();
  const [pending, setPending] = useState(view.pending?.last4 ?? null);
  const [open, setOpen] = useState(!view.current && !view.pending);
  const [f, setF] = useState<PartnerBankInput>(EMPTY);
  const [fe, setFe] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setErr(null); setFe({});
    const r = await api.call('link.partnerBank', { params: { id, key: k }, body: f });
    setBusy(false);
    if (!r.ok) { setErr(r.message); setFe(r.fieldErrors ?? {}); return; }
    setPending((r.data as { last4: string }).last4); setOpen(false); setF(EMPTY);
  };
  const input = (n: keyof PartnerBankInput, extra: Partial<React.ComponentProps<typeof Field>> = {}) => (
    <Field label={W.label[n]} value={f[n]} onChangeText={(v) => setF((x) => ({ ...x, [n]: v }))} error={fe[n]} testID={`pb-${n}`} {...extra} />
  );
  return (
    <Appear><View testID="partner-bank" style={{ gap: space.sm }}>
      <Text accessibilityRole="header" style={type.h3}>{W.title}</Text>
      {view.current ? <Text style={s.small} testID="pb-current">{W.current(view.current.last4, view.current.holder)}</Text> : null}
      {pending ? <Text style={s.small} testID="pb-pending">{W.pending(pending)}</Text> : null}
      {!view.current && !pending ? <Text style={s.small}>{W.none}</Text> : null}
      {!open ? <Button label={W.change} variant="outline" onPress={() => setOpen(true)} testID="pb-change" style={{ alignSelf: 'flex-start', minHeight: 40 }} /> : (
        <View accessibilityLabel="Bank account">
          {input('holder', { autoComplete: 'name', textContentType: 'name' })}
          {input('institution_no', { keyboardType: 'number-pad', maxLength: 3 })}
          {input('transit_no', { keyboardType: 'number-pad', maxLength: 5 })}
          {input('account_no', { keyboardType: 'number-pad', autoComplete: 'off', autoCorrect: false })}
          {err ? <Say tone="bad">{err}</Say> : null}
          <Button label={busy ? W.saving : W.save} onPress={() => void save()} busy={busy} testID="pb-save" style={{ alignSelf: 'flex-start' }} />
          <Small style={{ marginTop: space.sm }}>{W.note}</Small>
        </View>)}
    </View></Appear>
  );
}

/** REQ-473 (7021): the partner's contact name, mobile and email (web features/referral/PartnerContact.tsx). A new email waits for its link. */
export function PartnerContactForm({ id, k, view }: { id: string; k: string; view: AccPartner['contact'] }) {
  const { api } = useApp();
  const [v, setV] = useState(view);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<PartnerContactInput>({ contact_name: view.contact_name ?? '', phone: view.phone ? formatPhone(view.phone) : '', email: view.email ?? '' });
  const [fe, setFe] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setErr(null); setFe({});
    const r = await api.call('link.partnerContact', { params: { id, key: k }, body: f });
    setBusy(false);
    if (!r.ok) { setErr(r.message); setFe(r.fieldErrors ?? {}); return; }
    setV(r.data as AccPartner['contact']); setOpen(false);
  };
  const input = (n: keyof PartnerContactInput, extra: Partial<React.ComponentProps<typeof Field>> = {}) => (
    <Field label={CW.label[n]} value={f[n]} onChangeText={(x) => setF((y) => ({ ...y, [n]: x }))} error={fe[n]} testID={`pc-${n}`} {...extra} />
  );
  return (
    <Appear><View testID="partner-contact" style={{ gap: space.sm }}>
      <Text accessibilityRole="header" style={type.h3}>{CW.title}</Text>
      <Text style={s.small} testID="pc-current">{[v.contact_name, v.phone ? formatPhone(v.phone) : null, v.email].filter(Boolean).join(' · ')}</Text>
      {v.pending_email ? <Text style={s.small} testID="pc-pending">{CW.pending(v.pending_email)}</Text> : null}
      {!open ? <Button label={CW.change} variant="outline" onPress={() => setOpen(true)} testID="pc-change" style={{ alignSelf: 'flex-start', minHeight: 40 }} /> : (
        <View accessibilityLabel={CW.title}>
          {input('contact_name', { autoComplete: 'name', textContentType: 'name' })}
          {input('phone', { keyboardType: 'phone-pad', autoComplete: 'tel', textContentType: 'telephoneNumber' })}
          {input('email', { keyboardType: 'email-address', autoComplete: 'email', autoCapitalize: 'none', textContentType: 'emailAddress' })}
          {err ? <Say tone="bad">{err}</Say> : null}
          <Button label={busy ? CW.saving : CW.save} onPress={() => void save()} busy={busy} testID="pc-save" style={{ alignSelf: 'flex-start' }} />
        </View>)}
    </View></Appear>
  );
}

const s = StyleSheet.create({
  now: { overflow: 'hidden', gap: space.lg, padding: space.lg, borderRadius: radius.lg, backgroundColor: color.black },
  kicker: { fontFamily: font.semi, fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase', color: color.quiet },
  title: { ...type.h2, color: color.white, marginTop: -space.md + space.xs },
  detail: { ...type.small, color: color.line, marginTop: -space.md + space.xs },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 1, backgroundColor: color.body, borderRadius: radius.md, overflow: 'hidden' },
  fact: { flexGrow: 1, flexBasis: '45%', gap: 2, padding: space.md, backgroundColor: color.ink },
  factLabel: { fontFamily: font.semi, fontSize: 12, lineHeight: 18, color: color.quiet },
  factValue: { ...type.h3, color: color.white, fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderWidth: 1, borderColor: color.line, borderRadius: radius.md, backgroundColor: color.white },
  rowTitle: { fontFamily: font.semi, fontSize: 16, lineHeight: 24, color: color.ink },
  amt: { fontFamily: font.display, fontSize: 16, color: color.ink, fontVariant: ['tabular-nums'] },
  small: { ...type.small, color: color.body },
  chip: { overflow: 'hidden', minHeight: 24, lineHeight: 22, paddingHorizontal: 10, borderRadius: radius.pill, fontFamily: font.display, fontSize: 12, textTransform: 'none' },
  chipPaid: { backgroundColor: color.black, color: color.white },
  chipWait: { backgroundColor: color.warnSoft, color: color.warn },
  chipNone: { backgroundColor: color.white, color: color.ink, borderWidth: 1, borderStyle: 'dashed', borderColor: color.muted }
});
