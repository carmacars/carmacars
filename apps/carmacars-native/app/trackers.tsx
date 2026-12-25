import { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useAct, useApp, useLoad } from '@/app-state';
import { when } from '@/logic/format';
import { type } from '@/theme';
import { Busy, Button, Card, Empty, Failed, Field, Notice, P, Screen, Small } from '@/ui/kit';
import { WalletPasses } from '@/ui/wallet-passes';
import { newestFirst } from '../../../web/src/lib/sort.ts';

// REQ-1180: Trackers, for people who use CarmaCars trackers without renting a car (and anyone who has one). Each tracker with
// its live status and battery, the Rewards points it earns, and adding one with its serial number and the last 6 digits of
// its IMEI (both printed on the box). Rewards, referrals and the Wallet pass are the app's usual ones (Account).
export default function Trackers() {
  const { api, reloadMe } = useApp();
  const view = useLoad('tracker.view', () => api.call('tracker.view'));
  const { busy, error, act } = useAct();
  const [serial, setSerial] = useState('');
  const [imei, setImei] = useState('');
  const [label, setLabel] = useState('');
  const [referral, setReferral] = useState('');
  const add = async () => {
    const r = await act('add', () => api.call('tracker.join', { body: { serial: serial.trim(), imei6: imei.trim(), label: label.trim() || undefined, referral: referral.trim() || undefined } }));
    if (r.ok) { setSerial(''); setImei(''); setLabel(''); setReferral(''); view.reload(); void reloadMe(); }
  };
  const d = view.data;
  return (
    <Screen grouped onRefresh={view.reload} refreshing={view.refreshing} testID="trackers">
      <Stack.Screen options={{ title: 'My trackers' }} />
      {view.loading ? <Busy /> : !d ? <Failed message={view.error ?? 'Not loaded.'} onRetry={view.reload} /> : (
        <>
          {d.customer && d.points !== null ? <Card><Text style={type.h3}>{d.points.toLocaleString('en-CA')} points</Text><Small>You earn points every month a tracker reports, and for each friend you refer. See Rewards.</Small></Card> : null}
          {d.devices.length ? d.devices.map((x) => (
            <Card key={x.id}>
              <View style={{ gap: 4 }}>
                <Text style={type.h3}>{x.name}</Text>
                <P>{x.status}</P>
                <Small>{[x.reported_at ? `Last signal ${when(x.reported_at, false)}` : null, x.battery_pct !== null ? `Tracker battery ${x.battery_pct}%` : null, x.power_on === false ? 'Unplugged from the car' : null].filter(Boolean).join(' · ') || ' '}</Small>
              </View>
            </Card>
          )) : <Empty title="No trackers yet" body="Add the tracker from your box below." />}
          {d.alerts.length ? <Card><Text style={type.h3}>Alerts</Text>{newestFirst(d.alerts, 'at').map((a) => <View key={a.device + a.at} style={{ gap: 2 }}><P>{a.title}</P><Small>{[when(a.at, false), a.detail].filter(Boolean).join(' · ')}</Small></View>)}</Card> : null}
          {d.trips.length ? <Card><Text style={type.h3}>Recent trips</Text>{newestFirst(d.trips, 'started_at').map((t) => <View key={t.device + t.started_at} style={{ gap: 2 }}><P>{t.device}: {t.km} km</P><Small>{[when(t.started_at, false), t.max_speed_kmh ? `top speed ${t.max_speed_kmh} km/h` : null].filter(Boolean).join(' · ')}</Small></View>)}</Card> : null}
          {d.customer ? <WalletPasses /> : null}
        </>
      )}
      <Card>
        <Text style={type.h3}>Add a tracker</Text>
        <Small>The serial number and the last 6 digits of the IMEI are printed on the box and on the tracker.</Small>
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <Field label="Serial number" value={serial} onChangeText={setSerial} autoCapitalize="characters" autoCorrect={false} testID="tracker-serial" />
        <Field label="Last 6 digits of the IMEI" value={imei} onChangeText={setImei} keyboardType="number-pad" maxLength={6} testID="tracker-imei" />
        <Field label="Name (for example, My Civic)" value={label} onChangeText={setLabel} maxLength={40} testID="tracker-label" />
        <Field label="A friend's referral code (optional)" value={referral} onChangeText={setReferral} autoCapitalize="characters" autoCorrect={false} maxLength={24} testID="tracker-ref" />
        <Button label="Add this tracker" onPress={() => void add()} busy={busy === 'add'} disabled={serial.trim().length < 3 || !/^\d{6}$/.test(imei.trim())} testID="tracker-add" />
      </Card>
    </Screen>
  );
}
