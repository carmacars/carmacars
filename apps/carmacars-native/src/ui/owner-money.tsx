import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { color, font, motion, radius, space, textSize, type } from '@/theme';
import { Appear, Badge, Button, Check, Chip, Field, Notice, Pair, Row, Small, Wrap, useReducedMotion } from '@/ui/kit';
import { useAct, useApp, useLoad } from '@/app-state';
import { cash, day, type OwnerMoney } from '@/logic/owner-money';
import { BANKING, DEBIT_FORM, INVOICES, PAY_OFFLINE, PAYOUT_FORM, PAYOUT_WAITING, payoutStepRoute } from '../../../../web/src/features/app-words/owner-money.ts';
import { useRouter } from 'expo-router';
import { sureItIsYou } from '@/native';
import { FoldCard, IconTile, ItemRow, Pill, RAISED } from '@/ui/look';
import { ListGroup, ListRow } from '@/ui/list';
import { CarPhoto } from '@/ui/car-photo';
import type { IconName } from '@/ui/icons';
import type { Result } from '@/api/client';

// The owner money screens' parts, as the site's portal kit draws them (components/portal-ui: tabs, stat cards with the number
// roll, the bar chart, document rows, the timeline, the money rows, "More" disclosures; features/money/PayOffline). REQ-844.

/** The owner's Money read (owner.money): Money, a statement's fee day and Banking share it. */
export function useOwnerMoney() {
  const { api } = useApp();
  return useLoad<OwnerMoney>('owner.money', () => api.call('owner.money') as Promise<{ ok: true; data: OwnerMoney } | { ok: false; code: string; message: string }>);
}

/** REQ-1023 (6541, features/owner/CombineInvoices.tsx): combine the owner's open invoices into one, or split one they
 *  combined. Two presses: the first says what happens, the second does it; then the combined invoice (or the list) opens. */
export function CombineStep({ action, id, label, how, yes, onDone, testID }: { action: 'combine' | 'split'; id?: string; label: string; how: string; yes: string; onDone: (number: string) => void; testID: string }) {
  const { api } = useApp();
  const a = useAct();
  const [open, setOpen] = useState(false);
  const go = async () => {
    const r = await a.act('combine', () => api.call('owner.invoiceCombine', { body: { action, id } }));
    if (r.ok) { setOpen(false); onDone((r.data as { invoice_number: string }).invoice_number); }
  };
  return (
    <View testID={testID} style={{ marginVertical: space.sm }}>
      {!open ? <Button label={label} variant="outline" onPress={() => setOpen(true)} testID={`${testID}-open`} /> : (
        <View>
          <Small>{how}</Small>
          <Row style={{ marginTop: space.sm }}>
            <Button label={yes} busy={a.busy === 'combine'} onPress={() => void go()} testID={`${testID}-yes`} />
            <Button label={INVOICES.cancel} variant="ghost" onPress={() => { setOpen(false); a.setError(null); }} />
          </Row>
        </View>
      )}
      {a.error ? <Notice tone="bad">{a.error}</Notice> : null}
    </View>
  );
}

/** 6740 (features/owner/PayoutWaiting.tsx): "Your payout goes out once you:" with each missing step, a tap opens it. */
export function PayoutWaitingBlock({ steps }: { steps?: Array<{ code: string; label: string; href: string }> }) {
  const router = useRouter();
  if (!steps?.length) return null;
  return (
    <ListGroup title={PAYOUT_WAITING.title} testID="owner-payout-waiting">
      {steps.map((s, i) => <ListRow key={`${s.code}-${i}`} role="link" icon={/bank/i.test(s.label) ? 'wallet' : /invoice/i.test(s.label) ? 'file' : /profile|address/i.test(s.label) ? 'user' : 'alert'} label={s.label} onPress={() => router.push(payoutStepRoute(s.href) as never)} />)}
    </ListGroup>
  );
}

/** 6613 (features/owner/PayoutChoice.tsx): open invoices come off the payout, or the owner pays them first and gets it in full. */
export function PayoutChoiceBlock({ c, needed, onDone }: { needed: boolean; c: { choice: 'deduct' | 'pay_first'; chosen_at?: string | null; open_count: number; open_cents: number }; onDone: () => void }) {
  const { api } = useApp();
  const a = useAct();
  // asked while an invoice is open or the payout waits for the choice (web PayoutChoice.tsx)
  if (c.open_count < 1 && !needed) return null;
  const pick = async (choice: 'deduct' | 'pay_first') => {
    if ((choice === c.choice && c.chosen_at) || a.busy) return;
    const r = await a.act('choice', () => api.call('owner.payoutChoice', { body: { choice } }));
    if (r.ok) onDone();
  };
  return (
    <View testID="payout-choice" style={[RAISED, { padding: space.lg, marginBottom: space.md }]} accessibilityRole="radiogroup">
      <Text style={[type.h3, { marginBottom: space.sm }]}>{INVOICES.choiceTitle(c.open_count, cash(c.open_cents))}</Text>
      {(['deduct', 'pay_first'] as const).map((k) => (
        <Pressable key={k} testID={`payout-choice-${k}`} accessibilityRole="radio" accessibilityState={{ checked: !!c.chosen_at && c.choice === k, busy: a.busy === 'choice' }} disabled={!!a.busy} onPress={() => void pick(k)}
          style={({ pressed }) => [s.pick, !!c.chosen_at && c.choice === k && { borderColor: color.ink }, (pressed || !!a.busy) && { opacity: 0.6 }]}>
          <View style={[s.pickDot, !!c.chosen_at && c.choice === k && { borderColor: color.red, borderWidth: 6 }]} />
          <Text style={[type.body, { flex: 1, color: color.ink, fontFamily: font.semi }]}>{k === 'deduct' ? INVOICES.choiceDeduct : INVOICES.choicePayFirst}</Text>
        </Pressable>
      ))}
      <Small>{!c.chosen_at && needed ? INVOICES.choiceNone : c.choice === 'pay_first' ? INVOICES.choiceNowPayFirst : INVOICES.choiceNowDeduct}</Small>
      {a.error ? <Notice tone="bad">{a.error}</Notice> : null}
    </View>
  );
}

/** The tabs of a merged page (PortalTabs): chips, the chosen one black, with a count when there is one. */
export function Tabs<K extends string>({ tabs, current, onChange, counts = {} }: { tabs: Array<{ key: K; label: string }>; current: K; onChange: (k: K) => void; counts?: Partial<Record<K, number>> }) {
  return (
    <Wrap style={{ marginBottom: space.md }}>
      {tabs.map((t) => <Chip key={t.key} testID={`tab-${t.key}`} label={counts[t.key] ? `${t.label} ${counts[t.key]}` : t.label} on={current === t.key} onPress={() => onChange(t.key)} />)}
    </Wrap>
  );
}

/** The page's purpose line under its title. */
export const Purpose = ({ children }: { children: ReactNode }) => <Text style={[type.body, { color: color.muted, marginBottom: space.md }]}>{children}</Text>;

/** A "More" disclosure (details/summary): the summary opens it, the text arrives with the kit's fade. */
export function More({ summary, children, testID, icon = 'chart' }: { summary: string; children: ReactNode; testID?: string; icon?: IconName }) {
  return <FoldCard title={summary} icon={icon} testID={testID}>{children}</FoldCard>;
}

/** A number that rolls up to its value (AnimatedNumber); with Reduce Motion it is simply there. */
export function RollNumber({ value, format, style }: { value: number; format: (n: number) => string; style?: object }) {
  const reduce = useReducedMotion();
  const v = useRef(new Animated.Value(reduce ? value : 0)).current;
  const [shown, setShown] = useState(reduce ? value : 0);
  useEffect(() => {
    if (reduce) { setShown(value); return; }
    const id = v.addListener(({ value: x }) => setShown(Math.round(x)));
    const a = Animated.timing(v, { toValue: value, duration: motion.slow, useNativeDriver: false });
    a.start();
    return () => { a.stop(); v.removeListener(id); };
  }, [value, reduce, v]);
  return <Text style={style} accessibilityLabel={format(value)}>{format(shown)}</Text>;
}

/** A stat card (StatCard card): the label, the value (cents roll up), a line under it. */
export function Stat({ label, value, sub, testID, icon, lead }: { label: string; value: number | string; sub?: string; testID?: string; icon?: IconName; /** the one that matters most: the black card */ lead?: boolean }) {
  const fg = lead ? { color: color.white, fontSize: textSize.large, lineHeight: 40 } : { fontSize: textSize.figure, lineHeight: 30 };
  return (
    <View style={[RAISED, s.stat, lead && s.statLead]} testID={testID}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Text style={[type.label, { flex: 1, fontSize: textSize.sm, lineHeight: 19, color: lead ? color.onDarkSoft : color.muted }]}>{label}</Text>
        {icon ? <IconTile icon={icon} size={32} tone={lead ? 'red' : 'light'} /> : null}
      </Row>
      {typeof value === 'number' ? <RollNumber value={value} format={cash} style={[type.h2, fg, { fontVariant: ['tabular-nums'] }]} /> : <Text style={[type.h2, fg]}>{value}</Text>}
      {sub ? <Small style={lead ? { color: color.onDarkSoft } : undefined}>{sub}</Small> : null}
    </View>
  );
}

/** One of the owner's cars in a row that scrolls: its photo, name and state (REQ-1323). */
export function CarRailCard({ photo, name, sub, pill, onPress, testID }: { photo?: string | null; name: string; sub?: string | null; pill: { label: string; tone: string }; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={name} onPress={onPress} style={({ pressed }) => [RAISED, { width: 232 }, pressed && { opacity: 0.85 }]}>
      <CarPhoto uri={photo} alt={name} icon={44} style={{ width: '100%', aspectRatio: 3 / 2, borderTopLeftRadius: 16, borderTopRightRadius: 16 }} />
      <View style={{ padding: 12, gap: 4 }}>
        <Text style={[type.body, { color: color.ink, fontFamily: font.semi, lineHeight: 21 }]} numberOfLines={3}>{name}</Text>
        <Row style={{ gap: 8, flexWrap: 'wrap' }}>{pill.label ? <Pill label={pill.label} tone={pill.tone === 'live' ? 'ink' : pill.tone === 'ready' ? 'ok' : pill.tone === 'accent' ? 'red' : pill.tone === 'service' ? 'warn' : 'grey'} /> : null}{sub ? <Small>{sub}</Small> : null}</Row>
      </View>
    </Pressable>
  );
}

/** The bar chart (BarChart): bars grow in one after another; the chosen bar is red. */
export function Bars({ bars, selected, title, testID }: { bars: Array<{ key: string; label: string; short: string; value: number; display: string }>; selected?: string; title: string; testID?: string }) {
  const reduce = useReducedMotion();
  const max = Math.max(1, ...bars.map((b) => b.value));
  const grow = useRef(bars.map(() => new Animated.Value(reduce ? 1 : 0))).current;
  useEffect(() => {
    if (reduce) return;
    Animated.stagger(40, grow.map((g) => Animated.timing(g, { toValue: 1, duration: motion.slow, useNativeDriver: false }))).start();
  }, [reduce, grow]);
  return (
    <View testID={testID} accessible accessibilityLabel={`${title}: ${bars.map((b) => `${b.label}, ${b.display}`).join('; ')}.`}>
      <View style={s.bars}>
        {bars.map((b, i) => {
          const h = Math.max(2, (b.value / max) * 100);
          return (
            <View key={b.key} style={s.barCol}>
              <Animated.View style={[s.bar, { backgroundColor: selected === b.key ? color.red : color.ink, height: (grow[i] ?? new Animated.Value(1)).interpolate({ inputRange: [0, 1], outputRange: ['0%', `${h}%`] }) }]} />
            </View>
          );
        })}
      </View>
      <Row style={{ gap: 0 }}>{bars.map((b) => <Text key={b.key} style={[type.small, { flex: 1, textAlign: 'center', fontSize: 11 }, selected === b.key && { color: color.ink, fontFamily: font.semi }]}>{b.short}</Text>)}</Row>
    </View>
  );
}

const DOC_ICON: Record<string, IconName> = { ST: 'chart', INV: 'file', PAY: 'wallet', PO: 'wallet' };
/** A document row (DocumentRow): its badge (ST, INV), title, the lines under it, the amount and its status. */
export function DocRow({ badge, title, meta, amount, status, accent, action, onPress, testID }: {
  badge: string; title: string; meta: string[]; amount: string; status?: ReactNode; accent?: boolean; action?: ReactNode; onPress: () => void; testID?: string;
}) {
  return (
    <ItemRow testID={testID} label={`${title}, ${amount}`} lead={<IconTile icon={DOC_ICON[badge] ?? 'file'} size={44} tone={accent ? 'red' : 'light'} />} title={title} sub={meta.filter(Boolean).join(' · ')}
      right={amount} badge={status} foot={action || undefined} onPress={onPress} />
  );
}

/** A timeline row (TimelineItem): a dot for done, now or later, the title, amount and the lines under it. */
export function TimelineRow({ date, state, title, amount, meta, last }: { date: string; state: 'done' | 'now' | 'future'; title: string; amount: string; meta: string[]; last?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', gap: space.md }}>
      <View style={{ alignItems: 'center', width: 14 }}>
        <View style={[s.dot, state === 'done' ? { backgroundColor: color.ink, borderColor: color.ink } : state === 'now' ? { backgroundColor: color.red, borderColor: color.red } : null]} />
        {!last ? <View style={s.rail} /> : null}
      </View>
      <View style={{ flex: 1, paddingBottom: space.lg }}>
        <Small>{date}</Small>
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <Text style={[type.body, { color: color.ink, fontFamily: font.semi, flex: 1, textTransform: 'capitalize' }]}>{title}</Text>
          <Text style={[type.body, { color: color.ink, fontFamily: font.semi, fontVariant: ['tabular-nums'] }]}>{amount}</Text>
        </Row>
        <Small>{meta.filter(Boolean).join(' · ')}</Small>
      </View>
    </View>
  );
}

/** A money row (ow-rows): the title, the amount, and the details under it. */
export function MoneyRow({ title, amount, meta = [] }: { title: string; amount?: string; meta?: string[] }) {
  return (
    <View style={s.mrow}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Text style={[type.body, { color: color.ink, flex: 1 }]}>{title}</Text>
        {amount ? <Text style={[type.body, { color: color.ink, fontFamily: font.semi, fontVariant: ['tabular-nums'] }]}>{amount}</Text> : null}
      </Row>
      {meta.filter(Boolean).map((m, i) => <Small key={i}>{m}</Small>)}
    </View>
  );
}

/** A list of label and value pairs (Dl). */
export const Dl = ({ rows }: { rows: Array<[string, string]> }) => <View>{rows.map(([k, v]) => <Pair key={k} k={k} v={v} />)}</View>;

/** A status word as a badge: black for done (Paid), outlined for waiting, red for a problem (the site's badge classes). */
export function StatusBadge({ label, badge, testID }: { label: string; badge: string; testID?: string }) {
  const tone = /red/.test(badge) ? 'red' : /outline|grey/.test(badge) ? 'muted' : 'dark';
  return <View testID={testID}><Badge label={label} tone={tone} /></View>;
}

/** Paying without a card (PayOffline, 5110): Interac e-Transfer and, when the account is set, direct deposit. */
export interface OfflineCard { e_transfer_email: string | null; direct_deposit: { account_name: string | null; bank: string | null; institution: string | null; transit: string | null; account: string } | null }
export function PayOffline({ card, reference, amount, title = PAY_OFFLINE.title, testID = 'pay-offline' }: { card: OfflineCard | null; reference: string; amount?: string | null; title?: string; testID?: string }) {
  const dd = card?.direct_deposit ?? null;
  return (
    <View style={s.card} testID={testID}>
      <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>{title}</Text>
      <Pair k={PAY_OFFLINE.to} v={card?.e_transfer_email ?? PAY_OFFLINE.toFallback} strong />
      <Pair k={PAY_OFFLINE.message} v={reference} strong />
      {amount ? <Pair k={PAY_OFFLINE.amount} v={amount} strong /> : null}
      {dd ? (
        <>
          <Text style={[type.small, { color: color.body, marginTop: space.sm }]}>{PAY_OFFLINE.depositLead}<Text style={{ fontFamily: font.semi }}>{reference}</Text>{PAY_OFFLINE.depositRef}</Text>
          {dd.account_name ? <Pair k={PAY_OFFLINE.accountName} v={dd.account_name} /> : null}
          {dd.bank ? <Pair k={PAY_OFFLINE.bank} v={dd.bank} /> : null}
          <Pair k={PAY_OFFLINE.institution} v={dd.institution ?? ''} />
          <Pair k={PAY_OFFLINE.transit} v={dd.transit ?? ''} />
          <Pair k={PAY_OFFLINE.account} v={dd.account} />
        </>
      ) : null}
      <Small style={{ marginTop: space.sm }}>{PAY_OFFLINE.foot}</Small>
    </View>
  );
}

// ---------------------------------------------------------------- Banking (web app/owner/account/BankingTab.tsx)
/** Account > Banking: where we pay you, the automatic debit of your fees, and the saved payment methods. */
export function BankingTab({ d, onSaved }: { d: OwnerMoney; onSaved: () => void }) {
  const { home } = d;
  const current = home.payout_accounts.find((a) => a.is_current);
  const waiting = home.payout_accounts.filter((a) => !a.verified_at);
  const ad = home.auto_debit;
  const label = (a: (typeof home.payout_accounts)[number]) => (a.method === 'e_transfer' ? BANKING.eTransferTo(a.e_transfer_email) : BANKING.bankEnding(a.account_last4));
  const kind = home.owner.owner_type === 'corporation' ? 'business' : 'personal';
  const holder = home.owner.owner_type === 'corporation' ? home.owner.corporation_name ?? home.owner.legal_name : home.owner.legal_name;
  return (
    <>
      <Appear style={s.card}>
        <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>{BANKING.whereTitle}</Text>
        {current ? <Dl rows={[[BANKING.inUse, label(current)], [BANKING.verified, current.verified_at ? day(current.verified_at) : '']]} /> : <Small>{BANKING.noneYet}</Small>}
        {waiting.map((a) => <Notice key={a.id}>{BANKING.verifying(label(a), day(a.submitted_at))}</Notice>)}
        <PayoutForm onSaved={onSaved} />
      </Appear>
      <Appear delay={60} style={s.card}>
        <View testID="owner-auto-debit">
          <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>{BANKING.debitTitle}</Text>
          {ad.mandate ? <Dl rows={[[BANKING.bankAccount, BANKING.ending(ad.bank, ad.bank_last4)],
            [BANKING.nextDebit, ad.next_debit_on ? BANKING.nextDebitOn(cash(ad.next_debit_cents), day(ad.next_debit_on)) : BANKING.noneScheduled(day(ad.next_notice_on), day(ad.next_cycle_on))],
            ...(ad.processing_cents > 0 ? [[BANKING.processing, cash(ad.processing_cents)] as [string, string]] : []),
            ...(ad.paused ? [[BANKING.status, BANKING.paused] as [string, string]] : [])]} /> : null}
          {ad.setup_refused || !ad.mandate ? <Text style={[type.small, { color: color.body, marginBottom: space.sm }]} testID={ad.setup_refused ? 'debit-refused' : 'debit-missing'}>{ad.setup_refused ? BANKING.refused : BANKING.missing}</Text> : null}
          {ad.setup_refused ? null : <DebitSetupForm kind={kind} mandate={d.view.mandate} replace={ad.mandate} holderName={holder} onSaved={onSaved} />}
          {ad.mandate ? <More summary={BANKING.inForce} testID="pad-in-force"><Mandate kind={kind} m={d.view.mandate} /><Small>{BANKING.emailed}</Small></More> : null}
        </View>
      </Appear>
      <Appear delay={120} style={s.card}>
        <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>{BANKING.methodsTitle}</Text>
        {home.payment_methods.length ? <Dl rows={home.payment_methods.map((m) => [m.kind === 'card' ? BANKING.card : BANKING.pad, BANKING.methodLine(m.brand_or_bank, m.last4, m.is_default, m.status === 'pending')] as [string, string])} />
          : <Small>{BANKING.none}</Small>}
      </Appear>
      <More summary="If a debit is late" icon="info">{<Small>{`${ad.terms.late_fee_rule}${BANKING.payByCard}`}</Small>}</More>
    </>
  );
}

/** The pre-authorized debit agreement (MandateBlock): the database's text and the payee's details. */
function Mandate({ kind, m }: { kind: 'personal' | 'business'; m: OwnerMoney['view']['mandate'] }) {
  return (
    <View style={s.mandate} testID="pad-agreement">
      <Text style={[type.label, { marginBottom: space.xs }]}>{DEBIT_FORM.mandateTitle(kind)}</Text>
      {m[kind].map((t, i) => <Text key={i} style={[type.small, { color: color.body, marginBottom: space.xs }]}>{t}</Text>)}
      <Dl rows={m.payee} />
    </View>
  );
}

/** Where we pay you (PayoutForm): bank transfer or e-Transfer; submitPayoutAccount checks the numbers and words the errors. */
export function PayoutForm({ onSaved, save }: { onSaved: () => void; /** an Admin typing an owner's account saves through the Admin's own step */ save?: (p: Record<string, string>) => Promise<Result<'owner.payoutAccount'>> }) {
  const { api } = useApp();
  const a = useAct();
  const [done, setDone] = useState(false);
  const [p, setP] = useState({ method: 'bank_transfer' as 'bank_transfer' | 'e_transfer', account_holder: '', institution_no: '', transit_no: '', account_no: '', e_transfer_email: '' });
  const set = (k: keyof typeof p) => (v: string) => { setP({ ...p, [k]: v }); setDone(false); };
  const send = async () => {
    setDone(false);
    if (!(await sureItIsYou('Confirm your new payout details'))) { a.setError('Not confirmed, so nothing was changed.'); return; }
    const r = await a.act('payout', () => (save ? save(p) : api.call('owner.payoutAccount', { body: p })));
    if (r.ok) { setP({ ...p, account_no: '' }); setDone(true); onSaved(); }
  };
  const fe = a.fieldErrors;
  return (
    <View style={{ marginTop: space.md }} accessibilityLabel={PAYOUT_FORM.label}>
      <Wrap style={{ marginBottom: space.md }} >
        <Chip label={PAYOUT_FORM.bank} on={p.method === 'bank_transfer'} onPress={() => { setP({ ...p, method: 'bank_transfer' }); setDone(false); }} />
        <Chip label={PAYOUT_FORM.etransfer} on={p.method === 'e_transfer'} onPress={() => { setP({ ...p, method: 'e_transfer' }); setDone(false); }} />
      </Wrap>
      {p.method === 'bank_transfer' ? (
        <>
          <Field label={PAYOUT_FORM.holder} value={p.account_holder} onChangeText={set('account_holder')} autoComplete="name" />
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><Field label="Institution no." accessibilityLabel={PAYOUT_FORM.institution} value={p.institution_no} onChangeText={set('institution_no')} error={fe.institution_no} keyboardType="number-pad" maxLength={3} /></View>
            <View style={{ flex: 1 }}><Field label={PAYOUT_FORM.transit} value={p.transit_no} onChangeText={set('transit_no')} error={fe.transit_no} keyboardType="number-pad" maxLength={5} /></View>
          </Row>
          <Field label={PAYOUT_FORM.account} value={p.account_no} onChangeText={set('account_no')} error={fe.account_no} keyboardType="number-pad" autoComplete="off" help={PAYOUT_FORM.accountHint} />
        </>
      ) : <Field label={PAYOUT_FORM.email} value={p.e_transfer_email} onChangeText={set('e_transfer_email')} error={fe.e_transfer_email} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />}
      <Small style={{ marginBottom: space.sm }}>{p.method === 'e_transfer' ? PAYOUT_FORM.securityEtransfer : PAYOUT_FORM.security}</Small>
      {a.error && !Object.keys(fe).length ? <Notice tone="bad">{a.error}</Notice> : null}
      {done ? <Appear><Notice tone="ok" title={PAYOUT_FORM.receivedTitle}>{p.method === 'e_transfer' ? PAYOUT_FORM.receivedEtransfer : PAYOUT_FORM.received}</Notice></Appear> : null}
      <Button label={a.busy ? PAYOUT_FORM.saving : PAYOUT_FORM.submit} busy={!!a.busy} onPress={() => void send()} testID="payout-submit" />
    </View>
  );
}

/** Set up pre-authorized debit (DebitSetupForm, REQ-792): the bank account goes to Airwallex once and is not kept. */
function DebitSetupForm({ kind, mandate, replace, holderName, onSaved }: { kind: 'personal' | 'business'; mandate: OwnerMoney['view']['mandate']; replace: boolean; holderName: string; onSaved: () => void }) {
  const { api } = useApp();
  const a = useAct();
  const [open, setOpen] = useState(false);
  const [bank, setBank] = useState({ holder: holderName, institution: '', transit: '', account: '' });
  const [agree, setAgree] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const set = (k: keyof typeof bank) => (v: string) => setBank({ ...bank, [k]: v });
  const go = async () => {
    if (!agree) { setMsg({ kind: 'error', text: DEBIT_FORM.agreeFirst }); return; }
    setMsg(null);
    const r = await a.act('debit', () => api.call('owner.debitSetup', { body: { ...bank, institution: bank.institution.trim(), transit: bank.transit.trim(), account: bank.account.replace(/\s/g, '') } }));
    // refused because bank debit is not offered: the page is read again and shows the reason in place of this form (REQ-1152)
    if (!r.ok) { setMsg({ kind: 'error', text: r.message }); if (r.message === BANKING.refused) onSaved(); return; }
    setMsg({ kind: 'ok', text: (r.data as { message: string }).message });
    setBank({ holder: holderName, institution: '', transit: '', account: '' }); setAgree(false); setOpen(false); onSaved();
  };
  if (!open) return (
    <>
      {msg ? <Appear><Notice tone={msg.kind === 'ok' ? 'ok' : 'bad'}>{msg.text}</Notice></Appear> : null}
      <Button label={replace ? DEBIT_FORM.replace : DEBIT_FORM.setUp} variant={replace ? 'ghost' : 'outline'} onPress={() => { setOpen(true); setMsg(null); }} testID="debit-setup-open" />
    </>
  );
  return (
    <Appear>
      <View accessibilityLabel={DEBIT_FORM.label} testID="debit-setup-form">
        <Small style={{ marginBottom: space.sm }}>{DEBIT_FORM.lead}</Small>
        <Field label={DEBIT_FORM.holder} value={bank.holder} onChangeText={set('holder')} autoComplete="name" />
        <Row style={{ alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}><Field label="Institution no." accessibilityLabel={DEBIT_FORM.institution} value={bank.institution} onChangeText={set('institution')} keyboardType="number-pad" maxLength={3} /></View>
          <View style={{ flex: 1 }}><Field label={DEBIT_FORM.transit} value={bank.transit} onChangeText={set('transit')} keyboardType="number-pad" maxLength={5} /></View>
        </Row>
        <Field label={DEBIT_FORM.account} value={bank.account} onChangeText={set('account')} keyboardType="number-pad" autoComplete="off" maxLength={16} />
        <Mandate kind={kind} m={mandate} />
        <Check label={DEBIT_FORM.agree} on={agree} onChange={setAgree} testID="debit-setup-agree" />
        {msg ? <Notice tone={msg.kind === 'ok' ? 'ok' : 'bad'}>{msg.text}</Notice> : null}
        <Button label={a.busy ? DEBIT_FORM.sending : DEBIT_FORM.save} busy={!!a.busy} onPress={() => void go()} testID="debit-setup-submit" />
        <Button label={DEBIT_FORM.cancel} variant="ghost" onPress={() => setOpen(false)} />
      </View>
    </Appear>
  );
}

const s = StyleSheet.create({
  more: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 40 },
  stat: { flex: 1, minWidth: 150, padding: 14, gap: 4 },
  statLead: { backgroundColor: color.black, padding: 18, width: '100%', borderRadius: radius.lg },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, borderWidth: 1.5, borderColor: color.line, marginBottom: 8 },
  pickDot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: color.quiet },
  bars: { flexDirection: 'row', alignItems: 'flex-end', height: 140, gap: space.xs, marginBottom: space.xs },
  barCol: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  bar: { width: '100%', borderTopLeftRadius: radius.sm, borderTopRightRadius: radius.sm },
  doc: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, padding: space.md, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, backgroundColor: color.white, marginBottom: space.sm },
  docBadge: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: color.field, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: color.quiet, backgroundColor: color.white, marginTop: 3 },
  rail: { flex: 1, width: 2, backgroundColor: color.line, marginTop: 2 },
  mrow: { paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line, gap: 2 },
  mandate: { borderRadius: radius.md, backgroundColor: color.field, padding: space.md, marginVertical: space.sm },
  card: { borderRadius: radius.lg, backgroundColor: color.white, padding: space.lg, marginBottom: space.md }
});
