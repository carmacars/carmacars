// Mirrors web/src/features/push/PushPrompt.tsx
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Appear, Button, Card, H3, Notice, Row, Small } from '@/ui/kit';
import { useApp } from '@/app-state';
import { getFlag, setFlag } from '@/native';
import { enablePush, pushIsOn } from '@/push';
import type { ClientComp } from '../types';

// The phone asks for alerts through the app's own push (src/push): one short invitation, "Not now" hides it for 4 hours.
const KEY = 'push.prompt';
const QUIET_HOURS = 4;
type Role = 'renter' | 'owner' | 'investor' | 'staff' | 'field' | 'admin';
const WHAT: Record<Role, string> = {
  renter: 'Your offer, pickup details and our messages, the moment they happen.',
  owner: 'New bookings of your cars, payouts and incidents, the moment they happen.',
  investor: 'Returns paid and new statements, the moment they are ready.',
  staff: 'New requests, replies to answer and urgent alerts, the moment they happen.',
  field: 'New and changed jobs, the moment they are assigned.',
  admin: 'New requests, payments, messages and urgent alerts, the moment they happen.'
};
const SETTINGS: Record<Role, string> = { renter: '/account/profile', owner: '/owner/account', investor: '/investor/profile', staff: '/staff/profile', field: '/staff/field/profile', admin: '/admin/alerts?tab=settings' };
const WHY = 'Without alerts you miss what needs you: a message you must answer, a payment, a pickup that changes. Turning them on takes one tap, and you choose what reaches you in your settings.';

export const PushPrompt: ClientComp<{ portal: Role; moment?: { key: string; title: string; text: string }; ask?: { ask: boolean; why: string | null } | null }> = ({ p, ctx }) => {
  const app = useApp();
  const must = p.ask?.ask === true;
  const key = p.moment ? `${KEY}.${p.moment.key}` : KEY;
  const [show, setShow] = useState(false);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      const [on, t] = await Promise.all([pushIsOn(), getFlag(key)]);
      const quiet = !must && !!t && Date.now() - Number(t) < QUIET_HOURS * 3_600_000;
      // p.ask.why 'on' means alerts are on somewhere, a computer too: this phone still asks for itself (Dec 25)
      if (live) setShow(!on && !quiet);
    })();
    return () => { live = false; };
  }, [key, must]);
  if (!show && !done) return null;
  if (done) {
    return (
      <Appear><Card testID="push-prompt">
        <H3>Alerts are on for this device</H3>
        <Small>Choose what alerts you in your settings.</Small>
        <Row><Button label="Your settings" variant="outline" onPress={() => ctx.open(SETTINGS[p.portal])} /><Button label="Close" variant="ghost" onPress={() => { setDone(false); setShow(false); }} /></Row>
      </Card></Appear>
    );
  }
  return (
    <Appear><Card testID="push-prompt">
      <H3>{p.moment ? p.moment.title : 'Get alerts on this phone'}</H3>
      <Small>{p.moment ? p.moment.text : WHAT[p.portal]}</Small>
      <Small>{WHY}</Small>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <View style={{ height: 8 }} />
      <Row>
        <Button label={busy ? 'Turning on…' : 'Turn on'} busy={busy} testID="push-prompt-on" onPress={async () => {
          setBusy(true); setError(null);
          const r = await enablePush(app.api, app.portal);
          setBusy(false);
          if (r.ok) { setDone(true); setShow(false); } else setError(r.message);
        }} />
        <Button label="Not now" variant="ghost" testID="push-prompt-later" onPress={() => { void setFlag(key, String(Date.now())); setShow(false); }} />
      </Row>
    </Card></Appear>
  );
};
