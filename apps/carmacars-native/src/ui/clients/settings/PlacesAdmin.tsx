// Mirrors web/src/features/places/PlacesAdmin.tsx
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Check, Field, H3, Row, Small, P } from '@/ui/kit';
import { Disc, Pick, Status, useCall, type Say } from './_ui';
import type { ClientComp } from '../types';

interface Overview {
  settings: { place_hubs_index: boolean; sale_hubs_index: boolean; detailing_hubs_index: boolean; bodyshop_hubs_index: boolean; place_quality_gate: boolean; place_delivery_reach_km: number; place_db_cap_mb: number; sale_disclaimer: string };
  regions: Array<{ code: string; name: string; country: string; enabled: boolean; places: number; loaded_at: string | null; skipped: string | null }>;
  places: Record<string, Record<string, number>>;
  terms: Array<{ slug: string; vertical: string; phrase: string; title: string; canonical_slug: string | null; served: string; intent_note: string; is_active: boolean; sort_order: number }>;
  services: Array<{ code: string; vertical: string; name: string; description: string; from_price_cents: number | null; is_active: boolean }>;
  size: { db_bytes: number; cap_bytes: number; places: number; places_bytes: number };
  imports: Array<{ id: number; regions: string[]; started_at: string; finished_at: string | null; counts: Record<string, unknown>; error: string | null }>;
  origin: { label: string };
}
const MB = (b: number) => `${Math.round(Number(b) / 1048576).toLocaleString('en-CA')} MB`;
const VERT: Record<string, string> = { rental: 'Rental', sale: 'Buying help', detailing: 'Detailing', bodyshop: 'Body shop' };

function useRun(reload: () => void) {
  const { busy, fn } = useCall();
  const [res, setRes] = useState<Say>(null);
  const run = async (a: string, p: Record<string, unknown>, ok: string) => {
    const r = await fn('settings.placesAct', { a, p });
    setRes(r.ok ? { ok: true, text: ok } : { ok: false, text: r.message });
    if (r.ok) reload();
  };
  return { pending: busy, res, run };
}
type Run = ReturnType<typeof useRun>['run'];

export const PlaceSettings: ClientComp<{ o: Overview }> = ({ p, ctx }) => {
  const o = p.o;
  const { pending, res, run } = useRun(ctx.reload);
  const s = o.settings;
  const [v, setV] = useState({ reach: String(s.place_delivery_reach_km), cap: String(s.place_db_cap_mb), notice: s.sale_disclaimer });
  const sw = (k: keyof Overview['settings'], label: string, help: string) => (
    <View key={k}><Check sw label={`${label}. ${help}`} on={!!s[k]} onChange={(on) => { if (!pending) void run('place_settings_save', { [k]: on }, 'Saved.'); }} testID={`ps-${k}`} /></View>);
  return (
    <View testID="place-settings">
      {sw('place_hubs_index', 'Rental place pages in search', '/car-rental/<place> and /car-rental/<term>/<place>, and their sitemaps.')}
      {sw('sale_hubs_index', 'Buying help pages in search', '/buy/<term>/<place>. They say CarmaCars does not sell, lend or lease, and take a request.')}
      {sw('detailing_hubs_index', 'Detailing place pages in search', '/detailing/<term>/<place>.')}
      {sw('bodyshop_hubs_index', 'Body shop place pages in search', '/body-shop/<term>/<place>.')}
      <Field label={`Delivery reach (km from ${o.origin.label})`} keyboardType="number-pad" value={v.reach} onChangeText={(t) => setV({ ...v, reach: t })} />
      <Field label="Database size cap for the places import (MB)" keyboardType="number-pad" value={v.cap} onChangeText={(t) => setV({ ...v, cap: t })} />
      <Field label="Notice on buying help pages" multiline value={v.notice} onChangeText={(t) => setV({ ...v, notice: t })} help={'Say "we connect you" only once a partner exists.'} />
      <Button label="Save" busy={pending} onPress={() => void run('place_settings_save', { place_delivery_reach_km: Number(v.reach), place_db_cap_mb: Number(v.cap), sale_disclaimer: v.notice }, 'Saved.')} />
      <Status s={res} />
    </View>
  );
};

export const PlaceRegions: ClientComp<{ o: Overview }> = ({ p, ctx }) => {
  const o = p.o;
  const { pending, res, run } = useRun(ctx.reload);
  return (
    <View testID="place-regions">
      <Small>{`Database ${MB(o.size.db_bytes)} of the ${MB(o.size.cap_bytes)} cap; places ${o.size.places.toLocaleString('en-CA')} (${MB(o.size.places_bytes)}). A region has pages once the places workflow has loaded it (Actions, places, Run workflow).`}</Small>
      <Small>{Object.entries(o.places).map(([c, k]) => `${c}: ${Object.entries(k).map(([kind, n]) => `${n.toLocaleString('en-CA')} ${kind}`).join(', ')}`).join('. ')}</Small>
      <View style={{ height: 8 }} />
      {o.regions.map((r) => (
        <Card key={r.code}>
          <H3>{`${r.name} ${r.code}`}</H3>
          <Small>{`Places: ${r.places.toLocaleString('en-CA')}`}</Small>
          <Small>{`Loaded: ${r.loaded_at ? r.loaded_at.slice(0, 10) : r.skipped ?? 'Not yet'}`}</Small>
          <Check sw label={`Pages for ${r.name}`} on={r.enabled} onChange={(on) => { if (!pending) void run('place_settings_save', { region: r.code, enabled: on }, `${r.name} ${on ? 'on' : 'off'}.`); }} />
        </Card>
      ))}
      <Status s={res} />
    </View>
  );
};

function TermRow({ t, run, pending }: { t: Overview['terms'][number]; run: Run; pending: boolean }) {
  const [v, setV] = useState({ title: t.title, phrase: t.phrase, intent_note: t.intent_note, canonical_slug: t.canonical_slug ?? '', is_active: t.is_active });
  return (
    <View testID={`term-${t.slug}`}>
      <Field label={`${t.slug}: title`} value={v.title} onChangeText={(x) => setV({ ...v, title: x })} />
      <Field label="As searched" value={v.phrase} onChangeText={(x) => setV({ ...v, phrase: x })} />
      <Field label="What is true about it (tokens allowed)" multiline value={v.intent_note} onChangeText={(x) => setV({ ...v, intent_note: x })} />
      <Field label="Synonym of (empty: its own pages)" value={v.canonical_slug} onChangeText={(x) => setV({ ...v, canonical_slug: x })} />
      <Check sw label="On" on={v.is_active} onChange={(on) => setV({ ...v, is_active: on })} />
      <Button label="Save" variant="outline" disabled={pending} onPress={() => void run('place_term_save', { slug: t.slug, ...v }, `${v.title} saved.`)} />
    </View>
  );
}
function ServiceRow({ x, run, pending }: { x: Overview['services'][number]; run: Run; pending: boolean }) {
  const [price, setPrice] = useState(x.from_price_cents ? String(x.from_price_cents / 100) : '');
  return (
    <View testID={`svc-${x.code}`}>
      <Small>{`${VERT[x.vertical]}: ${x.name}`}</Small>
      <Field label={`Starting price for ${x.name}`} keyboardType="decimal-pad" placeholder="Price on request" value={price} onChangeText={setPrice} />
      <Button label="Save" variant="outline" disabled={pending} onPress={() => void run('shop_service_save', { code: x.code, from_price_cents: price ? Math.round(Number(price) * 100) : '' }, 'Saved.')} />
    </View>
  );
}

export const PlaceTerms: ClientComp<{ o: Overview }> = ({ p, ctx }) => {
  const o = p.o;
  const { pending, res, run } = useRun(ctx.reload);
  const [add, setAdd] = useState({ vertical: 'rental', slug: '', title: '' });
  return (
    <View testID="place-terms">
      {Object.keys(VERT).map((vt) => (
        <Disc key={vt} title={`${VERT[vt]} terms (${o.terms.filter((t) => t.vertical === vt).length})`}>
          {o.terms.filter((t) => t.vertical === vt).map((t) => <TermRow key={t.slug} t={t} run={run} pending={pending} />)}
        </Disc>
      ))}
      <Pick label="Family" value={add.vertical} options={Object.entries(VERT)} onChange={(vertical) => setAdd({ ...add, vertical })} />
      <Field label="Web address" placeholder="web-address" autoCapitalize="none" value={add.slug} onChangeText={(slug) => setAdd({ ...add, slug })} />
      <Field label="Title" placeholder="Title" value={add.title} onChangeText={(title) => setAdd({ ...add, title })} />
      <Button label="Add a term" variant="outline" disabled={pending} onPress={() => void run('place_term_save', add, 'Term added.')} />
      <H3>Services</H3>
      {o.services.map((x) => <ServiceRow key={x.code} x={x} run={run} pending={pending} />)}
      <Status s={res} />
    </View>
  );
};
