import { useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { Card, Chip, Field, Wrap } from '@/ui/kit';
import { color, font, space, TOUCH, type } from '@/theme';
import type { ClientComp } from '../types';
import { checkedOn, COVERAGE_HINT, COVERAGE_LABEL, daysLimit, filterCards, NO_FILTER, valueLimit, type CardFilter, type CardRow } from './rules';

// features/coverage/CardTable.tsx: the searchable list of the cards and their rental car coverage. The search and the
// filters only narrow it. The web's seven columns are one card per row on a phone, in the same order and words.
const COUNTRY: Array<[CardFilter['country'], string]> = [['all', 'Canada and the US'], ['CA', 'Canada'], ['US', 'United States']];
const VALUE: Array<[CardFilter['value'], string]> = [['any', 'Any limit'], ['65000', '$65,000 or more'], ['85000', '$85,000 or more'], ['100000', '$100,000 or more']];
const tid = (c: CardRow) => `card-${c.issuer}-${c.card}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');

function Ext({ url, label, hint }: { url: string; label: string; hint: string }) {
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={label} accessibilityHint={hint} onPress={() => void Linking.openURL(url)} hitSlop={8} style={{ minHeight: TOUCH, justifyContent: 'center' }}>
      <Text style={[type.body, { color: color.red, textDecorationLine: 'underline' }]}>{label}</Text>
    </Pressable>
  );
}
function Fact({ k, children }: { k: string; children: React.ReactNode }) {
  return <View style={s.fact}><Text style={[type.label, { color: color.muted }]}>{k}</Text>{children}</View>;
}

export const CardTable: ClientComp<{ rows: CardRow[] }> = ({ p }) => {
  const rows = useMemo(() => (Array.isArray(p.rows) ? p.rows : []), [p.rows]);
  const [f, setF] = useState<CardFilter>(NO_FILTER);
  const shown = useMemo(() => filterCards(rows, f), [rows, f]);
  const set = <K extends keyof CardFilter>(k: K, v: CardFilter[K]) => setF((x) => ({ ...x, [k]: v }));
  return (
    <View testID="card-coverage">
      <View accessibilityRole="search" accessibilityLabel="Filter the cards">
        <Field label="Search" placeholder="Bank or card, for example Aeroplan" autoComplete="off" autoCorrect={false} value={f.q} onChangeText={(v) => set('q', v)}
          returnKeyType="search" clearButtonMode="while-editing" testID="card-coverage-q" />
        <Text style={[type.label, { marginBottom: space.xs }]}>Issued in</Text>
        <Wrap style={{ marginBottom: space.md }}>{COUNTRY.map(([v, l]) => <Chip key={v} label={l} on={f.country === v} onPress={() => set('country', v)} testID={`card-coverage-country-${v}`} />)}</Wrap>
        <Text style={[type.label, { marginBottom: space.xs }]}>Covers cars priced up to</Text>
        <Wrap style={{ marginBottom: space.md }}>{VALUE.map(([v, l]) => <Chip key={v} label={l} on={f.value === v} onPress={() => set('value', v)} testID={`card-coverage-value-${v}`} />)}</Wrap>
        <Pressable accessibilityRole="switch" accessibilityLabel="Primary only" accessibilityState={{ checked: f.primary }} onPress={() => set('primary', !f.primary)} style={s.switchRow} testID="card-coverage-primary">
          <Text style={[type.body, { flex: 1 }]}>Primary only</Text>
          <Switch value={f.primary} onValueChange={(v) => set('primary', v)} trackColor={{ true: color.red, false: color.line }} thumbColor={color.white} accessibilityElementsHidden importantForAccessibility="no" />
        </Pressable>
      </View>
      <Text accessibilityLiveRegion="polite" style={[type.small, { marginVertical: space.sm }]} testID="card-coverage-count">{shown.length === rows.length ? `${rows.length} cards` : `${shown.length} of ${rows.length} cards`}</Text>
      <View accessibilityLabel="Credit cards and their rental car coverage">
        {shown.map((c) => (
          <Card key={c.id} testID={tid(c)}>
            <Text style={[type.small, { fontFamily: font.semi, color: color.muted }]}>{c.issuer}{c.country === 'US' ? ' (US)' : ''}</Text>
            <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>{c.card}</Text>
            <Fact k="Pays"><Text style={type.body}>{COVERAGE_LABEL[c.coverage]}</Text><Text style={type.small}>{COVERAGE_HINT[c.coverage]}</Text></Fact>
            <Fact k="Car value limit"><Text style={[type.body, c.max_msrp_cents ? { fontVariant: ['tabular-nums'] } : null]}>{valueLimit(c)}</Text></Fact>
            <Fact k="Longest rental"><Text style={type.body}>{daysLimit(c)}</Text></Fact>
            {c.exclusions || c.conditions || c.car_sharing || c.note ? (
              <Fact k="Key exclusions and conditions">
                {c.exclusions ? <Text style={type.body}><Text style={{ fontFamily: font.semi }}>Excluded:</Text> {c.exclusions}</Text> : null}
                {c.conditions ? <Text style={type.body}><Text style={{ fontFamily: font.semi }}>To use it:</Text> {c.conditions}</Text> : null}
                {c.car_sharing ? <Text style={type.body}><Text style={{ fontFamily: font.semi }}>Car sharing:</Text> {c.car_sharing}</Text> : null}
                {c.note ? <Text style={[type.body, { color: color.muted }]}>{c.note}</Text> : null}
              </Fact>) : null}
            <Fact k="Official guide">
              {c.guide_url ? <Ext url={c.guide_url} label={`${c.issuer}'s guide`} hint={`For the ${c.card}. Opens in the browser.`} /> : <Text style={[type.body, { color: color.muted }]}>Ask the issuer</Text>}
            </Fact>
            <Fact k="Last checked">
              <Text style={type.body}>{checkedOn(c.last_checked)}</Text>
              {c.issuer_checked ? <Text style={type.small}>In the issuer’s document</Text>
                : <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}><Text style={type.small}>Unverified{c.source_url ? ': ' : ''}</Text>{c.source_url ? <Ext url={c.source_url} label="source" hint="Opens in the browser." /> : null}</View>}
            </Fact>
          </Card>
        ))}
      </View>
      {!shown.length ? <Text style={[type.body, { color: color.muted }]} testID="card-coverage-none">No card matches. Clear the search or choose a lower limit.</Text> : null}
    </View>
  );
};

const s = StyleSheet.create({
  fact: { paddingVertical: space.xs, gap: 2, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  switchRow: { flexDirection: 'row', alignItems: 'center', minHeight: TOUCH, gap: space.md }
});
