// Mirrors web/src/features/admin/AdminForms.tsx
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Field, Notice, P, Row, Small } from '@/ui/kit';
import { dollars, Pick, Status, useCall, type Say } from './_ui';
import type { ClientComp } from '../types';
import { space } from '@/theme';

type Std = { insurance_fee_cents: number; tracker_fee_cents: number; revenue_share_bps: number; install_fee_cents: number; vehicle_count?: number };
type Cur = { insurance_fee_cents: number; tracker_fee_cents: number; revenue_share_bps: number; install_fee_cents: number; special_terms: string | null };
const METHODS: Record<string, string> = { lease_existing_corporation: 'Lease, existing corporation', lease_new_owner_corporation: 'Lease, new Owner Corporation', co_registrant: 'Co-Registrant', transfer: 'Transfer', none: 'None (Turo-Only)' };

export const TermsForm: ClientComp<{ ownerId: string; vehicleId: string; standard: Std | null; mode: string; method: string | null; options: Array<{ method: string; label: string; recommended: boolean }>; current: Cur | null }> = ({ p, ctx }) => {
  const { standard, current, options } = p;
  const { busy, fn } = useCall();
  const base = current ?? standard;
  const [t, setT] = useState({
    management_mode: p.mode, onboarding_method: p.method ?? options.find((o) => o.recommended)?.method ?? options.find((o) => o.method === 'transfer')?.method ?? options[0]?.method ?? (p.mode === 'turo_only' ? 'none' : ''),
    insurance: dollars(base?.insurance_fee_cents), tracker: dollars(base?.tracker_fee_cents), share: base ? String(base.revenue_share_bps / 100) : '', install: dollars(base?.install_fee_cents), special_terms: current?.special_terms ?? ''
  });
  const [res, setRes] = useState<{ ok: boolean; message: string; fieldErrors?: Record<string, string> } | null>(null);
  const err = (k: string) => (res && !res.ok ? res.fieldErrors?.[k] : undefined);
  const set = (k: keyof typeof t) => (v: string) => setT((x) => ({ ...x, [k]: v }));
  const offGrid = standard && (Math.round(Number(t.insurance) * 100) !== standard.insurance_fee_cents || Math.round(Number(t.tracker) * 100) !== standard.tracker_fee_cents
    || Math.round(Number(t.share) * 100) !== standard.revenue_share_bps || Math.round(Number(t.install) * 100) !== standard.install_fee_cents || t.special_terms.trim() !== '');
  const submit = async () => { const r = await fn('settings.setVehicleTerms', { ownerId: p.ownerId, vehicleId: p.vehicleId, t }); setRes(r.ok ? { ok: true, message: '' } : r); if (r.ok) ctx.reload(); };
  return (
    <View testID="terms-form" accessibilityLabel="Terms">
      <Pick label="Management Mode" value={t.management_mode} options={[['managed', 'Managed'], ['self_managed', 'Self-Managed'], ['turo_only', 'Turo-Only']]}
        onChange={(v) => setT((x) => ({ ...x, management_mode: v, share: v === 'self_managed' ? '0' : x.share }))} />
      <Pick label="Onboarding Method" value={t.management_mode === 'turo_only' ? 'none' : t.onboarding_method}
        options={t.management_mode === 'turo_only' ? [['none', 'None (Turo-Only)']] : options.map((o) => [o.method, `${o.label ?? METHODS[o.method]}${o.recommended ? ' (recommended)' : ''}`] as [string, string])} onChange={set('onboarding_method')} />
      {err('onboarding_method') ? <Small>{err('onboarding_method')}</Small> : null}
      <Field label="Insurance Fee a month ($)" value={t.insurance} onChangeText={set('insurance')} error={err('insurance')} keyboardType="decimal-pad" />
      <Field label="Tracker Fee a month ($)" value={t.tracker} onChangeText={set('tracker')} error={err('tracker')} keyboardType="decimal-pad" />
      <Field label="Management fee (Revenue Share, %)" value={t.share} onChangeText={set('share')} error={err('share')} keyboardType="decimal-pad" />
      <Field label="Install Fee ($)" value={t.install} onChangeText={set('install')} error={err('install')} keyboardType="decimal-pad" />
      <Field label="Special terms (optional)" value={t.special_terms} onChangeText={set('special_terms')} />
      {standard ? <Small>{`Standard grid for ${standard.vehicle_count ?? 1} vehicle${standard.vehicle_count === 1 ? '' : 's'}: $${dollars(standard.insurance_fee_cents)} insurance, $${dollars(standard.tracker_fee_cents)} tracker, ${standard.revenue_share_bps / 100}% share, $${dollars(standard.install_fee_cents)} install.${offGrid ? ' These terms are off the grid: saving records your approval as Admin.' : ''}`}</Small> : null}
      {res && !res.ok ? <Notice tone="bad">{res.message}</Notice> : null}
      {res?.ok ? <Notice tone="ok">Terms saved.</Notice> : null}
      <View style={{ height: space.sm }} />
      <Button label={busy ? 'Saving' : current ? 'Update terms' : offGrid ? 'Approve and set terms' : 'Set terms (standard grid)'} busy={busy} onPress={() => void submit()} />
    </View>
  );
};

export const PendingTerms: ClientComp<{ ownerId: string; vehicleId: string }> = ({ p, ctx }) => {
  const { busy, fn } = useCall();
  const [msg, setMsg] = useState<Say>(null);
  const go = async (yes: boolean) => { const r = await fn('settings.approveVehicleTerms', { ownerId: p.ownerId, vehicleId: p.vehicleId, yes }); setMsg(r.ok ? null : { ok: false, text: r.message }); if (r.ok) ctx.reload(); };
  return (
    <View>
      <Row><Button label="Approve these terms" busy={busy} onPress={() => void go(true)} /><Button label="Refuse" variant="outline" busy={busy} onPress={() => void go(false)} /></Row>
      <Status s={msg} />
    </View>
  );
};

export const IssueInvoices: ClientComp<{ ownerId: string; count: number }> = ({ p, ctx }) => {
  const { busy, fn } = useCall();
  const [res, setRes] = useState<Say>(null);
  return (
    <View>
      <Small>The first and last month invoice follows your choice for each car, on the Terms tab: Send invoice now, Draft only, Already paid or No invoice. Nothing is invoiced without it.</Small>
      <View style={{ height: space.sm }} />
      <Button label={busy ? 'Applying' : p.count === 0 ? 'Nothing waiting' : 'Apply the choices made'} variant="outline" busy={busy} disabled={p.count === 0} testID="issue-upfront"
        onPress={async () => {
          const r = await fn<{ count: number }>('settings.issueUpfrontInvoices', { ownerId: p.ownerId });
          if (!r.ok) { setRes({ ok: false, text: r.message }); return; }
          setRes({ ok: true, text: r.data.count ? `${r.data.count} invoice${r.data.count === 1 ? '' : 's'} made as chosen.` : 'Nothing to make: a car without a choice is on Admin > Today.' }); ctx.reload();
        }} />
      {p.count === 0 ? <Small>Nothing is waiting: a car needs an invoice choice on its Terms tab first</Small> : null}
      <Status s={res} />
    </View>
  );
};

export const SendLinkForm: ClientComp<{ kind: 'invite' | 'portal'; email?: string; name?: string }> = ({ p }) => {
  const { busy, fn } = useCall();
  const [email, setEmail] = useState(p.email ?? '');
  const [name, setName] = useState(p.name ?? '');
  const [res, setRes] = useState<{ ok: boolean; text: string; fe?: Record<string, string> } | null>(null);
  return (
    <View accessibilityLabel={p.kind === 'invite' ? 'Invite an owner' : 'Send a sign-in link'}>
      {p.kind === 'invite' ? <Field label="Name" value={name} onChangeText={setName} /> : null}
      <Field label="Email" keyboardType="email-address" autoCapitalize="none" value={email} onChangeText={setEmail} error={res && !res.ok ? res.fe?.email : undefined} />
      {res && !res.ok ? <Notice tone="bad">{res.text}</Notice> : null}
      {res?.ok ? <Notice tone="ok">{res.text}</Notice> : null}
      <Button label={busy ? 'Sending' : p.kind === 'invite' ? 'Send invitation' : 'Send a sign-in link to the owner portal'} variant="outline" busy={busy}
        onPress={async () => { const r = await fn<{ url: string }>('settings.sendOwnerLink', { kind: p.kind, email, name }); setRes(r.ok ? { ok: true, text: `Sent. The link: ${r.data.url}` } : { ok: false, text: r.message, fe: r.fieldErrors }); }} />
    </View>
  );
};

export const TrackerActions: ClientComp<{ ownerId: string | null; vehicleId: string | null; label?: string; installed?: boolean; canIssue?: boolean }> = ({ p, ctx }) => {
  const { busy, fn } = useCall();
  const [msg, setMsg] = useState<Say>(null);
  const { installed = true, canIssue = true, label = 'Issue tracker install invoice' } = p;
  return (
    <View>
      <Row style={{ flexWrap: 'wrap' }}>
        {canIssue ? <Button label={busy ? 'Issuing' : label} variant="outline" busy={busy} testID={p.vehicleId ? `tracker-invoice-${p.vehicleId.slice(0, 8)}` : 'tracker-invoices-all'}
          onPress={async () => { const r = await fn<{ count: number }>('settings.issueTrackerInvoices', { ownerId: p.ownerId, vehicleIds: p.vehicleId ? [p.vehicleId] : null }); setMsg(r.ok ? { ok: true, text: `${r.data.count} invoice${r.data.count === 1 ? '' : 's'} issued.` } : { ok: false, text: r.message }); if (r.ok) ctx.reload(); }} /> : null}
        {p.vehicleId && installed ? <Button label="Record tracker installed today" variant="outline" busy={busy}
          onPress={async () => { const r = await fn('settings.recordTrackerInstalled', { ownerId: p.ownerId ?? '', vehicleId: p.vehicleId }); setMsg(r.ok ? null : { ok: false, text: r.message }); if (r.ok) ctx.reload(); }} /> : null}
      </Row>
      <Status s={msg} />
    </View>
  );
};
