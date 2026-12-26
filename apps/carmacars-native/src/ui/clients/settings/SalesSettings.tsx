// Mirrors web/src/features/sales-leads/SalesSettings.tsx
import { useState } from 'react';
import { Button, Card, Field, H2, Small } from '@/ui/kit';
import { say, Status, useCall, type Say } from './_ui';
import { space } from '@/theme';
import type { ClientComp } from '../types';

type LeadType = 'renter' | 'owner' | 'partner';
interface S { claim_minutes: Record<LeadType, number>; extend_max_minutes: number; max_active: number; hot_hours: number; hot_recent_minutes?: number; hot_alert_minutes?: number; updated_at: string; updated_by: string | null; claim_cooldown_minutes?: number; lead_cs_hold_minutes?: number | null; lead_cap_base?: number; lead_cap_per_wins?: number; lead_cap_max?: number }
const TYPE_LABEL: Record<LeadType, string> = { renter: 'Renter', owner: 'Owner', partner: 'Partner' };

export const SalesSettings: ClientComp<{ s: S }> = ({ p, ctx }) => {
  const s = p.s;
  const { busy, fn } = useCall();
  const [msg, setMsg] = useState<Say>(null);
  const [v, setV] = useState<Record<string, string>>(() => ({
    renter_minutes: String(s.claim_minutes.renter ?? 15), owner_minutes: String(s.claim_minutes.owner ?? 15), partner_minutes: String(s.claim_minutes.partner ?? 15),
    lead_cap_base: String(s.lead_cap_base ?? 3), lead_cap_per_wins: String(s.lead_cap_per_wins ?? 5), lead_cap_max: String(s.lead_cap_max ?? 10),
    claim_cooldown_minutes: String(s.claim_cooldown_minutes ?? 5), hot_hours: String(s.hot_hours), hot_recent_minutes: String(s.hot_recent_minutes ?? 30), hot_alert_minutes: String(s.hot_alert_minutes ?? 120), lead_cs_hold_minutes: s.lead_cs_hold_minutes ? String(s.lead_cs_hold_minutes) : ''
  }));
  const num = (name: string, label: string, hint: string) => <Field key={name} label={label} help={hint} keyboardType="number-pad" value={v[name] ?? ''} onChangeText={(t) => setV((x) => ({ ...x, [name]: t }))} />;
  const save = async () => {
    const p2 = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'lead_cs_hold_minutes' ? x.trim() : Number(x)]));
    const r = await fn('settings.leadAct', { action: 'sales_lead_settings_save', p: p2 });
    setMsg(say(r, 'Saved.')); if (r.ok) ctx.reload();
  };
  return (
    <Card testID="sales-settings">
      <H2 style={{ marginTop: 0 }}>Lead claims</H2>
      <Small style={{ marginBottom: space.md }}>{"Leads are never given out by themselves: they wait here for any onboarded salesperson to claim."}</Small>
      {(['renter', 'owner', 'partner'] as LeadType[]).map((k) => num(`${k}_minutes`, `${TYPE_LABEL[k]} leads: a claim holds (minutes)`, k === 'owner' ? 'A day (1440) by default.' : '15 by default.'))}
      {num('lead_cap_base', 'Open leads every salesperson may hold (not closed: won, lost or handled)', '3 by default. At their cap, they close or unclaim one to take another.')}
      {num('lead_cap_per_wins', 'One more open lead for every (leads won in the last 30 days)', '5 by default. Only won counts.')}
      {num('lead_cap_max', 'The most open leads anyone may hold', '10 by default.')}
      {num('claim_cooldown_minutes', 'One new claim every (minutes)', '5 by default. 0: no pacing. Admins are not paced.')}
      {num('hot_hours', 'Next lead gives new leads first for (hours after they came in)', 'The oldest new lead nobody holds goes first. 24 by default.')}
      {num('hot_recent_minutes', 'A message, request or offer answer is hot for (minutes)', '30 by default. A person on the site, or waiting for an answer, is hot too.')}
      {num('hot_alert_minutes', 'Hot lead alert: once per lead every (minutes)', '120 by default. To who has the lead if on shift, else Sales on shift, else the Admins.')}
      <Field label="Customer service and Fleet: a lead they handle on a call is held for (minutes)" keyboardType="number-pad" placeholder="Same as a Sales claim" value={v.lead_cs_hold_minutes ?? ''} onChangeText={(t) => setV((x) => ({ ...x, lead_cs_hold_minutes: t }))}
        help="When customer service or Fleet answer or place a call with a lead, or add a note, the lead is theirs for this long so Sales do not contact it meanwhile; each new handled call adds the time again." />
      <Button label="Save" busy={busy} onPress={() => void save()} testID="sales-settings-save" />
      {s.updated_by ? <Small>{`Last changed by ${s.updated_by}.`}</Small> : null}
      <Status s={msg} />
    </Card>
  );
};
