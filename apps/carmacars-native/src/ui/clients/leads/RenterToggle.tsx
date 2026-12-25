import { useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Appear, Badge, Busy, Button, Small } from '@/ui/kit';
import { RowButton } from '../common/parts';
import type { ClientComp, ClientCtx } from '../types';
import { $, contextLine, d, DEPOSIT_WORDS, owedWords, signalGroup, statusWord, t, type LeadContext, type Signal } from './model';
import { useLeads } from './parts';

// web/src/features/sales-leads/RenterToggle.tsx and RenterContext.tsx. A lead card's Renter button (2411): opens the whole
// person behind the lead under the card, read when first opened.
type Portal = '/admin' | '/staff';
export const RenterToggle: ClientComp<{ lead: string; portal: Portal; renterLink?: boolean }> = ({ p: { lead, portal, renterLink = true }, ctx }) => {
  const leads = useLeads();
  const [open, setOpen] = useState(false);
  const [c, setC] = useState<LeadContext | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && !c) {
      setPending(true);
      const r = await leads.context<LeadContext>(lead);
      setPending(false);
      if (r.ok) { setC(r.data); setErr(null); } else setErr(r.message);
    }
  };
  return (
    <View>
      <RowButton label={open ? 'Hide the person' : 'The person'} variant="ghost" onPress={() => void toggle()} testID="lead-renter-toggle" />
      {open ? (pending && !c ? <Busy label="Loading everything we know…" rows={3} />
        : err ? <Text accessibilityRole="alert" style={type.small}>{err}</Text>
          : c ? <Appear><RenterContext c={c} portal={portal} renterLink={renterLink} ctx={ctx} /></Appear> : null) : null}
    </View>
  );
};

const GROUP_LABEL: Record<string, string> = { talk: 'Talked', site: 'On the site', money: 'Booked', lead: 'Lead' };
const ROLE_LABEL: Record<string, string> = { renter: 'Renter', owner: 'Owner', partner: 'Partner', investor: 'Investor', staff: 'Staff' };
const B = ({ children }: { children: ReactNode }) => <Text style={{ fontFamily: font.semi, color: color.ink }}>{children}</Text>;
const Red = ({ children }: { children: ReactNode }) => <Text style={{ fontFamily: font.semi, color: color.red }}>{children}</Text>;
const Line = ({ children, muted }: { children: ReactNode; muted?: boolean }) => <Text style={[type.small, { color: muted ? color.muted : color.body, marginBottom: space.xs }]}>{children}</Text>;
const None = ({ what }: { what: string }) => <Line muted>{what}</Line>;
const Go = ({ label, onPress }: { label: string; onPress: () => void }) => <Text accessibilityRole="link" onPress={onPress} style={{ color: color.red }}>{label}</Text>;

function Section({ title, n, children, testId, open: first = false }: { title: string; n?: number; children: ReactNode; testId: string; open?: boolean }) {
  const [open, setOpen] = useState(first);
  return (
    <View testID={testId} style={{ borderTopWidth: 1, borderColor: color.line }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${title}${n !== undefined ? ` (${n})` : ''}`} onPress={() => setOpen(!open)}
        style={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Text style={{ color: color.muted }}>{open ? '▾' : '▸'}</Text>
        <Text style={[type.body, { flexShrink: 1 }]}><B>{title}</B>{n !== undefined ? <Text style={{ color: color.muted }}> ({n})</Text> : null}</Text>
      </Pressable>
      {open ? <Appear style={{ paddingBottom: space.sm }}>{children}</Appear> : null}
    </View>
  );
}

/** The signals timeline: everything the person did with us, newest first. */
function SignalTimeline({ items }: { items: Signal[] }) {
  if (!items.length) return <None what="No calls, texts, messages, visits or bookings yet." />;
  return <View testID="rc-signals">{items.map((s, i) => (
    <Line key={`${s.at}-${i}`}><Text style={{ color: color.muted }}>{t(s.at)}</Text> {GROUP_LABEL[signalGroup(s.type)]} · <B>{s.title}</B>{s.detail ? `: ${s.detail}` : ''}</Line>))}</View>;
}

/** The whole person behind a lead (read lead_context), the same for an Admin and staff. */
export function RenterContext({ c, portal, renterLink = true, ctx }: { c: LeadContext; portal: Portal; renterLink?: boolean; ctx: ClientCtx }) {
  const owed = owedWords(c.balance ?? null, $);
  const name = c.contact.preferred_name && c.contact.preferred_name !== c.contact.name ? `${c.contact.name ?? ''} (goes by ${c.contact.preferred_name})` : c.contact.name;
  const renterHref = c.renter_id && renterLink ? (portal === '/admin' ? `/admin/renters/${c.renter_id}` : `/staff/renters?id=${c.renter_id}`) : null;
  const others = c.leads?.filter((l) => !l.this) ?? [];
  return (
    <View accessibilityLabel="The person behind this lead" testID="renter-context" style={{ backgroundColor: color.field, borderRadius: radius.md, padding: space.md, marginBottom: space.md }}>
      <Line><B>{name || 'No name'}</B>{renterHref ? <> · <Go label="Renter record" onPress={() => ctx.open(renterHref)} /></> : null}</Line>
      <Line muted>{contextLine(c)}{c.roles.length ? ` · ${c.roles.map((r) => ROLE_LABEL[r] ?? r).join(', ')}` : ''}</Line>
      <Line>{[c.contact.phone, c.contact.email, c.contact.city].filter(Boolean).join(' · ') || <Text style={{ color: color.muted }}>No phone or email</Text>}</Line>
      <Line>
        Account: {c.account.has_sign_in ? (c.account.email_confirmed ? 'signed up, email confirmed' : 'signed up, email not confirmed') : 'none'}
        {c.account.renter ? <> · Licence verified: <B>{c.account.licence_verified ? 'yes' : 'no'}</B></> : null}
        {c.account.since ? ` · since ${d(c.account.since)}` : ''}
        {c.account.blocked ? <> · <Red>Blocked</Red></> : null}
      </Line>
      {c.intent && c.intent.label !== 'unknown' ? <Line>Intent: <B>{c.intent.label} ({c.intent.score})</B>{c.intent.reasons?.length ? <Text style={{ color: color.muted }}> · {c.intent.reasons.slice(0, 4).map((r) => r.label).join(', ')}</Text> : null}</Line> : null}
      {!c.full ? <Line muted>{c.why_limited}</Line> : <>
        {owed || c.deposit ? <Line>{owed ? <Red>{owed}</Red> : 'Nothing owed'}{c.deposit ? ` · Deposit: ${DEPOSIT_WORDS[c.deposit.state] ?? c.deposit.state}${c.deposit.held_cents ? ` (${$(c.deposit.held_cents)})` : ''}` : ''}</Line> : null}
        <Section title="Bookings" n={c.bookings?.length ?? 0} testId="rc-bookings" open={!!c.bookings?.length}>
          {c.bookings?.length ? c.bookings.map((b) => (
            <View key={b.number} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs, marginBottom: space.xs }}>
              <Go label={b.number} onPress={() => ctx.open(`${portal}/bookings/${encodeURIComponent(b.number)}`)} />
              {b.upcoming ? <Badge label="Upcoming" tone="muted" /> : null}<Badge label={statusWord(b.status)} tone="muted" />
              <Small style={{ flexShrink: 1 }}>{b.car ?? ''} · {d(b.pickup_at)} to {d(b.return_at)}{b.total_cents ? ` · ${$(b.total_cents)}` : ''}{b.open_cents ? <Red> · {$(b.open_cents)} open</Red> : null}</Small>
            </View>)) : <None what="No bookings." />}
        </Section>
        <Section title="Signals" n={c.signals?.length ?? 0} testId="rc-signals-sec" open><SignalTimeline items={c.signals ?? []} /></Section>
        <Section title="Earlier leads and requests" n={others.length + (c.requests?.length ?? 0) + (c.offers?.length ?? 0)} testId="rc-leads">
          {c.requests?.map((r, i) => <Line key={`r${i}`}><B>{r.label}</B>{r.booking_number ? ` · ${r.booking_number}` : ''} · {t(r.at)}</Line>)}
          {c.offers?.map((o) => <Line key={`${o.booking}-${o.version}`}>Offer {o.booking} v{o.version}: {statusWord(o.status)} {o.car ?? ''}{o.total_cents ? ` · ${$(o.total_cents)}` : ''}{o.sent_at ? ` · sent ${t(o.sent_at)}` : ''}{o.by ? ` by ${o.by}` : ''}</Line>)}
          {others.length ? others.map((l) => <Line key={l.id}><Go label={l.source} onPress={() => ctx.open(`${portal}/sales-leads/${l.id}`)} /> · {t(l.at)} · {l.outcome ?? (l.handled ? 'handled' : l.status)}{l.excerpt ? <Text style={{ color: color.muted }}>: {l.excerpt}</Text> : null}</Line>)
            : !c.requests?.length && !c.offers?.length ? <None what="This is their first lead." /> : null}
        </Section>
        <Section title="Messages, calls and texts" n={c.activity?.length ?? 0} testId="rc-activity">
          {c.activity?.length ? c.activity.map((a, i) => <Line key={i}><Text style={{ color: color.muted }}>{t(a.at)}</Text> <B>{a.title}</B>{a.by ? ` (${a.by})` : ''}{a.body ? `: ${a.body.slice(0, 240)}` : ''}</Line>)
            : <None what="Nothing on their renter record yet; the lead's own calls and chat are above." />}
          {renterHref ? <Line><Go label="Their full activity log" onPress={() => ctx.open(renterHref)} /></Line> : null}
        </Section>
        <Section title="Notes, reviews, incidents" n={(c.notes?.length ?? 0) + (c.reviews?.length ?? 0) + (c.incidents?.length ?? 0) + (c.staff_note ? 1 : 0)} testId="rc-notes">
          {c.staff_note ? <Line><B>Staff note:</B> {c.staff_note}</Line> : null}
          {c.notes?.length ? c.notes.map((n) => <Line key={n.id}><Text style={{ color: color.muted }}>{t(n.at)} · {n.author}</Text>: {n.body}</Line>) : <None what="No notes." />}
          {c.reviews?.map((r, i) => <Line key={`v${i}`}><Text accessibilityLabel={`${r.rating} stars`}>{'★'.repeat(r.rating)}</Text> {r.title ?? ''}{r.booking ? ` · ${r.booking}` : ''} · {d(r.at)}{r.body ? <Text style={{ color: color.muted }}>: {r.body}</Text> : null}</Line>)}
          {c.incidents?.map((x) => <Line key={x.number}>Incident {x.number} ({x.kind}) on {x.booking}: {statusWord(x.status)}{x.claims.length ? ` · claims ${x.claims.map((k) => `${k.number} ${k.status}`).join(', ')}` : ''}</Line>)}
        </Section>
        <Section title="Who has handled them" n={c.handled_by?.length ?? 0} testId="rc-handled">
          {c.handled_by?.length ? c.handled_by.map((h) => <Line key={h.id}><B>{h.name}</B>: {h.what.join(', ')}</Line>) : <None what="Nobody yet." />}
        </Section>
      </>}
    </View>
  );
}
