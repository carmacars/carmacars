import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { color, font, radius, space, type } from '@/theme';
import { Busy, Button, Notice, Small } from '@/ui/kit';
import type { ClientComp, ClientCtx } from '../types';
import { pickPhoto, useCall, wire } from '../booking/parts';
import { failed, useField } from './parts';

// web/src/features/field/IdMatch.tsx (REQ-1367): the one ID step. Licence and photo of the person side by side; a missing
// or unclear one is taken here; "It's a match" approves all at once and keeps who and when; "Not a match" stops the handover.
interface Upload { id: string; kind: string; driver_id: string | null; status: string; mime_type: string | null; url?: string | null }
interface Driver { driver_id: string; full_name: string; date_of_birth: string | null; licence_expiry: string | null; verified_on: string | null }
interface Data { drivers: Driver[]; uploads: Upload[] }
const SIDES = [['licence_front', 'Licence'], ['selfie', 'Their photo'], ['licence_back', 'Licence, back']] as const;
const newest = (ups: Upload[], driver: string, kind: string) => ups.filter((u) => u.driver_id === driver && u.kind === kind && u.status !== 'rejected').at(-1);

export const IdMatch: ClientComp<{ job: string; booking: string; started: boolean }> = ({ p, ctx }) => <Match job={p.job} booking={p.booking} started={p.started} ctx={ctx} />;

function Match({ job, booking, started, ctx }: { job: string; booking: string; started: boolean; ctx: ClientCtx }) {
  const { act, fn } = useField();
  const { fn: call } = useCall();
  const [d, setD] = useState<Data | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [doubt, setDoubt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const r = await fn<Data>('licenceLoad', { job }); if (r.ok) setD(r.data); else setMsg(failed(r)); }, [job]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  const take = async (driver: string, kind: string) => {
    const x = await pickPhoto({ camera: true, name: `${kind}.jpg` });
    if (!x.ok) { if (x.message) setMsg(x.message); return; }
    setMsg(null); setBusy(true);
    const r = await call<{ check: string | null }>('booking.staffLicenceUpload', { booking, driver, kind, file: wire(x.file) });
    if (!r.ok) { setBusy(false); setMsg(r.message); return; }
    await load(); setBusy(false);
    if (r.data?.check) void call<{ retake: string | null }>('booking.staffLicenceCheck', { check: r.data.check }).then((c) => { if (c.ok && c.data?.retake) setMsg(c.data.retake); }).catch(() => undefined);
  };
  const answer = async (face: 'match' | 'unsure', checked?: boolean) => {
    setMsg(null); setBusy(true);
    const r = await act<{ approved: number; refused: Array<{ item: string; message: string }>; confirm?: string }>('licence_approve_all', { job, face, ...(checked ? { checked } : {}) });
    if (!r.ok) { setBusy(false); setMsg(failed(r)); return; }
    setDoubt(r.data.confirm ?? null);
    if (face === 'match' && r.data.refused.length) setMsg(r.data.refused[0]!.message.replace(/^.*?ERROR:\s*/, ''));
    await load(); setBusy(false); ctx.reload();
  };

  if (!d) return msg ? <Notice tone="bad">{msg}</Notice> : <Busy label="Loading their ID" rows={2} />;
  const complete = d.drivers.every((dr) => dr.verified_on || SIDES.every(([k]) => newest(d.uploads, dr.driver_id, k)));
  return (
    <View testID="id-match" style={{ gap: space.sm }}>
      {d.drivers.map((dr) => (
        <View key={dr.driver_id} style={{ gap: space.xs }}>
          <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{dr.full_name}</Text>
          <Small>Born {dr.date_of_birth ?? '?'} · expires {dr.licence_expiry ?? '?'}</Small>
          <View style={s.pair}>
            {SIDES.map(([k, t]) => {
              const u = newest(d.uploads, dr.driver_id, k);
              return (
                <View key={k} style={k === 'licence_back' ? s.wide : s.half}>
                  {u?.url && u.mime_type !== 'application/pdf' ? <Image source={{ uri: u.url }} style={k === 'licence_back' ? s.back : s.img} contentFit="contain" cachePolicy="none" accessibilityLabel={t} />
                    : u?.url ? <Button label="Open the PDF" variant="outline" onPress={() => void WebBrowser.openBrowserAsync(u.url!)} />
                      : <View style={[k === 'licence_back' ? s.back : s.img, s.none]}><Small>No photo</Small></View>}
                  <Button label={`${u ? 'Retake' : 'Take'}: ${t}`} variant="outline" size="sm" flat disabled={busy} onPress={() => void take(dr.driver_id, k)} testID={`id-take-${k}`} />
                </View>);
            })}
          </View>
        </View>))}
      {doubt ? <>
        <Notice tone="bad">{`${doubt}. Check it on the original licence.`}</Notice>
        <Button label="I checked it: it’s a match" size="lg" busy={busy} onPress={() => void answer('match', true)} testID="id-match-checked" />
      </> : <>
        <Small>{started ? 'Compare the person in front of you with the licence and their photo.' : 'With the renter? Press Start, then check their ID.'}</Small>
        <Button label={busy ? 'Working' : 'It’s a match'} size="lg" busy={busy} disabled={!complete || !started} onPress={() => void answer('match')} testID="id-match-yes" />
      </>}
      {!complete ? <Small>Take the missing photos first.</Small> : null}
      {!sure ? <Button label="Not a match" variant="outline" disabled={busy} onPress={() => setSure(true)} testID="id-match-no" />
        : <Button label="Yes, stop the handover" disabled={busy} onPress={() => void answer('unsure')} testID="id-match-no-sure" />}
      {msg ? <Notice tone="bad">{msg}</Notice> : null}
    </View>
  );
}

const s = StyleSheet.create({
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  half: { flexGrow: 1, flexBasis: '45%', minWidth: 0, gap: space.xs },
  wide: { flexBasis: '100%', gap: space.xs },
  img: { width: '100%', aspectRatio: 0.75, borderRadius: radius.sm, backgroundColor: color.field },
  back: { width: '100%', aspectRatio: 1.6, borderRadius: radius.sm, backgroundColor: color.field },
  none: { alignItems: 'center', justifyContent: 'center' }
});
