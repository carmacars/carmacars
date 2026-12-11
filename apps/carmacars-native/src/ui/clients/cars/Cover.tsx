import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Image } from 'expo-image';
import { font, space, type } from '@/theme';
import { Button } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Line, Msg, Section, Seg, useCall, usePhotoUrls, useRun, type Res } from './parts';

// Mirrors web/src/features/listing/Cover.tsx: the listing's first photo, plain, with a model, or the flyer; switchable any time.
type Style = 'plain' | 'model' | 'flyer';
type Made = { style: 'model' | 'flyer'; status: 'queued' | 'made' | 'needs_gemini' | 'failed'; path: string | null; provider: string | null; note: string | null; current: boolean; at: string };
type Data = { style: Style; cover_photo: string | null; shown: string | null; covers: Made[]; flyer: { headline?: string; offer?: string; cta?: string; badge?: string } };
const STYLES: ReadonlyArray<readonly [Style, string, string]> = [
  ['plain', 'Plain car', 'The cover photo as it is.'],
  ['model', 'With a model', 'A car-show photo: the image model adds a fully clothed adult model beside the car.'],
  ['flyer', 'Flyer', 'The cover with the price a day, the offer, the call to action and the logo.']
];
const STATUS: Record<Made['status'], string> = { queued: 'Being made', made: 'Made', needs_gemini: 'Needs the image model', failed: 'Failed' };

export const ListingCover: ClientComp<{ vehicle: string }> = ({ p: { vehicle } }) => {
  const { fn } = useCall();
  const [d, setD] = useState<Data | null>(null);
  const [msg, setMsg] = useState<Res>(null);
  const { pending, run } = useRun();
  const [tick, setTick] = useState(0);
  const load = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => { let on = true; void fn<Data>('staffRead', { what: 'listing_cover', p: { vehicle } }).then((r) => { if (on && r.ok) setD(r.data); }); return () => { on = false; }; }, [vehicle, tick, fn]);
  const mine = d?.covers.find((c) => c.style === d.style) ?? null;
  const busy = mine?.status === 'queued';
  useEffect(() => { if (!busy) return; const t = setInterval(load, 8000); return () => clearInterval(t); }, [busy, load]);
  const urls = usePhotoUrls([d?.shown]);
  if (!d) return null;
  const set = (style: Style, remake = false) => run(async () => {
    const r = await fn<Data>('staffDo', { action: 'listing_cover_set', p: { vehicle, style, remake }, refresh: ['/cars'] });
    if (r.ok) { setD(r.data); setMsg({ ok: true, text: style === 'plain' ? 'The plain cover photo shows first.' : remake ? 'Being made again.' : 'Chosen. It shows first once it is made; the plain cover shows until then.' }); }
    else setMsg({ ok: false, text: r.message });
  });
  return (
    <Section title="First photo" testID="listing-cover">
      <Line muted>What shows first on the site and in the Marketplace kit. Switch any time; the other photos stay as they are.</Line>
      <Seg value={d.style} options={STYLES.map(([v, label]) => [v, label] as const)} onChange={(v) => { if (!pending && v !== d.style) set(v); }} />
      <Line muted>{STYLES.find(([v]) => v === d.style)?.[2]}</Line>
      {d.style !== 'plain' ? <View testID="listing-cover-state">
        {d.shown && urls[d.shown] ? <Image source={{ uri: urls[d.shown]! }} style={{ width: '100%', aspectRatio: 3 / 2, borderRadius: 8, marginBottom: space.sm }} contentFit="cover" accessibilityLabel="The first photo as shown" /> : null}
        <Text style={[type.small, { marginBottom: space.sm }]}>
          {mine ? <><Text style={{ fontFamily: font.semi }}>{STATUS[mine.status]}</Text>{mine.status === 'made' && !mine.current ? ' (out of date: being made again with the new price or photo)' : ''}{mine.note && mine.status !== 'made' ? `: ${mine.note}` : ''}</> : 'Not made yet.'}
          {!d.shown ? ' The plain cover shows until it is made.' : ''}
        </Text>
        {d.style === 'flyer' ? <Line muted>{[d.flyer.headline, d.flyer.offer, d.flyer.cta, d.flyer.badge].filter(Boolean).join(' · ')}</Line> : null}
        <Button label={busy ? 'Being made…' : 'Make it again'} variant="outline" disabled={pending || busy} onPress={() => set(d.style, true)} testID="listing-cover-remake" />
      </View> : null}
      <Msg r={msg} />
    </Section>
  );
};
