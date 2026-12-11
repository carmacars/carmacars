// Mirrors web/src/features/live/SignalSettings.tsx
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Check, Field, H2, H3, Notice, P, Pair, Small } from '@/ui/kit';
import { Pick, useCall } from './_ui';
import type { ClientComp } from '../types';

type Action = 'chat' | 'discount' | 'assign' | 'similar' | 'none';
interface Rule { code: string; grp: string; label: string; explain: string; enabled: boolean; weight: number; t1: number | null; t2: number | null; t1_label: string | null; t2_label: string | null; param: string | null; param_label: string | null; action: Action; message: string; alert_on_own?: boolean }
interface Config { hot_score: number; warm_score: number; strong_weight: number; medium_weight: number; notify_hot: boolean; discount_enabled: boolean; discount_percent: number; discount_max_cents: number | null; discount_valid_days: number; discount_daily_cap: number; discount_cs: boolean; discount_message: string }
interface Data { rules: Rule[]; config: Config; can_edit: boolean; week: { hot: number; acted: number; discounts: number; discounts_used: number } }
const GROUPS = ['intent', 'urgency', 'value', 'hesitation', 'context'];
const GROUP_WORDS: Record<string, string> = { intent: 'Intent', urgency: 'Urgency', value: 'Value', hesitation: 'Hesitation', context: 'Context' };
const ACTION_WORDS: Record<Action, string> = { chat: 'Invite to chat', discount: 'Offer a discount code', assign: 'Assign to Sales', similar: 'Suggest a similar free car', none: 'No action' };
const ACTIONS: Action[] = ['chat', 'discount', 'assign', 'similar', 'none'];
type Edit = Partial<Pick<Rule, 'enabled' | 'weight' | 't1' | 't2' | 'param' | 'label' | 'action' | 'message'>>;

function Num({ label, value, onChange, disabled }: { label: string; value: number | null; onChange: (v: number | null) => void; disabled?: boolean }) {
  const [t, setT] = useState(value === null ? '' : String(value));
  return <Field label={label} keyboardType="decimal-pad" editable={!disabled} value={t} onChangeText={(v) => { setT(v); onChange(v.trim() === '' || Number.isNaN(Number(v)) ? null : Number(v)); }} />;
}

export const SignalSettings: ClientComp<{ initial: Data }> = ({ p }) => {
  const initial = p.initial;
  const { busy, call } = useCall();
  const [rules, setRules] = useState(initial.rules);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [cfg, setCfg] = useState<Config>(initial.config);
  const [msg, setMsg] = useState('');
  const [cmsg, setCmsg] = useState('');
  const can = initial.can_edit;
  const w = initial.week;
  const set = (code: string, e: Edit) => { setRules((rs) => rs.map((r) => (r.code === code ? { ...r, ...e } : r))); setEdits((x) => ({ ...x, [code]: { ...x[code], ...e } })); };
  const saveRules = async () => {
    const list = Object.entries(edits).map(([code, e]) => ({ code, ...e }));
    if (!list.length) { setMsg('Nothing changed.'); return; }
    const r = await call<{ saved: number }>('admin', 'live_rules_save', { rules: list });
    if (r.ok) { setEdits({}); setMsg(`Saved ${r.data.saved} signal${r.data.saved === 1 ? '' : 's'}. The next look at each visit uses them.`); } else setMsg(r.message);
  };
  const saveCfg = async () => {
    const r = await call('admin', 'live_config_save', { ...cfg, discount_max_cents: cfg.discount_max_cents ?? '' });
    setCmsg(r.ok ? 'Saved.' : r.message);
  };
  return (
    <View testID="signal-settings">
      <Card>
        <Pair k="Hot visits, 7 days" v={String(w.hot)} strong />
        <Pair k="Actions taken, 7 days" v={String(w.acted)} strong />
        <Pair k="Discount codes sent, 7 days" v={`${w.discounts} (${w.discounts_used} used in 30 days)`} strong />
      </Card>
      {!can ? <Notice>Only an Admin changes these settings.</Notice> : null}
      <Card>
        <H3>Score and actions</H3>
        <Small>The booking likelihood of a visit is the sum of the points of its signals, from 0 to 100. A signal is strong or medium from the points below.</Small>
        <View style={{ height: 8 }} />
        <Num label="Hot from" value={cfg.hot_score} disabled={!can} onChange={(v) => setCfg({ ...cfg, hot_score: v ?? 0 })} />
        <Num label="Warm from" value={cfg.warm_score} disabled={!can} onChange={(v) => setCfg({ ...cfg, warm_score: v ?? 0 })} />
        <Num label="Strong signal from (points)" value={cfg.strong_weight} disabled={!can} onChange={(v) => setCfg({ ...cfg, strong_weight: v ?? 0 })} />
        <Num label="Medium signal from (points)" value={cfg.medium_weight} disabled={!can} onChange={(v) => setCfg({ ...cfg, medium_weight: v ?? 0 })} />
        <Check label="Alert staff on Live visitors when a visitor turns hot (in the page; on the desktop only for those who turned on desktop alerts in Live chat, and never in the site check's quiet hours)" on={cfg.notify_hot} onChange={(v) => { if (can) setCfg({ ...cfg, notify_hot: v }); }} />
        <Check label="Staff may send a discount code from Live visitors" on={cfg.discount_enabled} onChange={(v) => { if (can) setCfg({ ...cfg, discount_enabled: v }); }} />
        <Num label="Discount (%)" value={cfg.discount_percent} disabled={!can} onChange={(v) => setCfg({ ...cfg, discount_percent: v ?? 0 })} />
        <Num label="At most off a booking ($)" value={cfg.discount_max_cents === null ? null : cfg.discount_max_cents / 100} disabled={!can} onChange={(v) => setCfg({ ...cfg, discount_max_cents: v === null ? null : Math.round(v * 100) })} />
        <Num label="Valid for (days)" value={cfg.discount_valid_days} disabled={!can} onChange={(v) => setCfg({ ...cfg, discount_valid_days: v ?? 1 })} />
        <Num label="Codes a day per person" value={cfg.discount_daily_cap} disabled={!can} onChange={(v) => setCfg({ ...cfg, discount_daily_cap: v ?? 0 })} />
        <Check label="Customer service may send codes too (Admins and Sales always may)" on={cfg.discount_cs} onChange={(v) => { if (can) setCfg({ ...cfg, discount_cs: v }); }} />
        <Field label="Discount message ({code}, {percent}, {valid_until} and {first_name_sp} are filled in)" multiline maxLength={600} editable={can} value={cfg.discount_message} onChangeText={(v) => setCfg({ ...cfg, discount_message: v })} />
        {can ? <Button label="Save score and actions" busy={busy} onPress={() => void saveCfg()} /> : null}
        {cmsg ? <Small>{cmsg}</Small> : null}
      </Card>
      {GROUPS.map((g) => (
        <View key={g} testID={`rules-${g}`}>
          <H2>{GROUP_WORDS[g]}</H2>
          {rules.filter((r) => r.grp === g).map((r) => (
            <Card key={r.code} testID="rule">
              <Check label={r.label} on={r.enabled} onChange={(v) => { if (can) set(r.code, { enabled: v }); }} />
              <Num label="Points" value={r.weight} disabled={!can} onChange={(v) => set(r.code, { weight: v ?? 0 })} />
              <Small>{r.explain}</Small>
              <Check label="Alert on its own (Admins and on-duty customer service and Sales, once a visitor a day)" on={!!r.alert_on_own} testID={`alert-own-${r.code}`} onChange={async (on) => {
                if (!can) return;
                setRules((rs) => rs.map((x) => (x.code === r.code ? { ...x, alert_on_own: on } : x)));
                const res = await call('ops', 'live_signal_alert_save', { code: r.code, alert_on_own: on });
                setMsg(res.ok ? `${r.label}: ${on ? 'alerts on its own now' : 'no longer alerts on its own'}.` : res.message);
                if (!res.ok) setRules((rs) => rs.map((x) => (x.code === r.code ? { ...x, alert_on_own: !on } : x)));
              }} />
              {r.t1_label ? <Num label={r.t1_label} value={r.t1} disabled={!can} onChange={(v) => set(r.code, { t1: v })} /> : null}
              {r.t2_label ? <Num label={r.t2_label} value={r.t2} disabled={!can} onChange={(v) => set(r.code, { t2: v })} /> : null}
              {r.param_label ? <Field label={`${r.param_label} (separated by commas)`} multiline editable={can} value={r.param ?? ''} onChangeText={(v) => set(r.code, { param: v })} /> : null}
              <Pick label="Suggested action" value={r.action} disabled={!can} options={ACTIONS.map((a) => [a, ACTION_WORDS[a]] as [Action, string])} onChange={(v) => set(r.code, { action: v })} />
              <Field label="Message to suggest" multiline maxLength={600} editable={can} value={r.message} onChangeText={(v) => set(r.code, { message: v })} />
            </Card>
          ))}
        </View>
      ))}
      {can ? <Button label="Save the signals" busy={busy} onPress={() => void saveRules()} testID="save-rules" /> : null}
      {msg ? <Small>{msg}</Small> : null}
      <P>{"In messages, {car}, {other}, {days}, {pickup}, {booking}, {topics}, {similar}, {first_name_sp} and {staff} are filled in from the visit. The first six signals (offer opened, change proposal, pay page left, request stopped, returning visitor, viewing spree) keep their thresholds in Program settings, group \"Live visitors and live chat\"."}</P>
    </View>
  );
};
