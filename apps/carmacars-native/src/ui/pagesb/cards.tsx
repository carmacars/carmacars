import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import type { BCardRow } from '../../../../../web/src/features/mobile-api/routes-pages.ts';
import { color, space, type } from '@/theme';
import { Card, Check, Chip, Field, Small, Wrap } from '@/ui/kit';
import { useOpenLink } from '@/ui/pagesb/blocks';
import { checkedOn, COVERAGE_HINT, COVERAGE_LABEL, daysLimit, filterCards, NO_FILTER, valueLimit, type CardFilter } from '../../../../../web/src/features/coverage/cards.ts';

// REQ-844 slice 1, pages B: the searchable card list of /credit-card-rental-coverage (web/src/features/coverage/CardTable.tsx),
// with the same filter rules and words; on a phone each card is a card, not a table row.
const COUNTRY: Array<[CardFilter['country'], string]> = [['all', 'Canada and the US'], ['CA', 'Canada'], ['US', 'United States']];
const VALUE: Array<[CardFilter['value'], string]> = [['any', 'Any limit'], ['65000', '$65,000 or more'], ['85000', '$85,000 or more'], ['100000', '$100,000 or more']];

export function CardTable({ rows }: { rows: BCardRow[] }) {
  const go = useOpenLink();
  const [f, setF] = useState<CardFilter>(NO_FILTER);
  const shown = useMemo(() => filterCards(rows, f), [rows, f]);
  const set = <K extends keyof CardFilter>(k: K, v: CardFilter[K]) => setF((x) => ({ ...x, [k]: v }));
  const line = (b: string, t: string | null) => (t ? <Text style={[type.small, { marginTop: 4 }]}><Text style={{ color: color.ink, fontWeight: '700' }}>{b} </Text>{t}</Text> : null);
  return (
    <View testID="card-coverage" style={{ marginTop: space.md }}>
      <Field label="Search" placeholder="Bank or card, for example Aeroplan" value={f.q} onChangeText={(q) => set('q', q)} autoCorrect={false} autoCapitalize="none" />
      <Text style={[type.label, { marginBottom: space.xs }]}>Issued in</Text>
      <Wrap style={{ marginBottom: space.md }}>{COUNTRY.map(([k, w]) => <Chip key={k} label={w} on={f.country === k} onPress={() => set('country', k)} />)}</Wrap>
      <Text style={[type.label, { marginBottom: space.xs }]}>Covers cars priced up to</Text>
      <Wrap style={{ marginBottom: space.md }}>{VALUE.map(([k, w]) => <Chip key={k} label={w} on={f.value === k} onPress={() => set('value', k)} />)}</Wrap>
      <Check label="Primary only" on={f.primary} onChange={(v) => set('primary', v)} />
      <Small style={{ marginVertical: space.sm }}>{shown.length === rows.length ? `${rows.length} cards` : `${shown.length} of ${rows.length} cards`}</Small>
      {shown.map((c) => (
        <Card key={c.id}>
          <Text style={type.small}>{c.issuer}{c.country === 'US' ? ' (US)' : ''}</Text>
          <Text style={type.h3}>{c.card}</Text>
          <Text style={[type.label, { color: color.red, marginTop: space.xs }]} accessibilityHint={COVERAGE_HINT[c.coverage]}>{COVERAGE_LABEL[c.coverage]}</Text>
          {line('Car value limit:', valueLimit(c))}
          {line('Longest rental:', daysLimit(c))}
          {line('Excluded:', c.exclusions)}
          {line('To use it:', c.conditions)}
          {line('Car sharing:', c.car_sharing)}
          {c.note ? <Small style={{ marginTop: 4 }}>{c.note}</Small> : null}
          {c.guide_url ? <Text accessibilityRole="link" style={[type.label, { color: color.red, marginTop: space.xs, paddingVertical: 12, minHeight: 44, alignSelf: 'flex-start' }]} onPress={() => go(c.guide_url!)}>{c.issuer}&apos;s guide</Text>
            : <Small style={{ marginTop: space.sm }}>Ask the issuer</Small>}
          <Small style={{ marginTop: 4 }}>Last checked {checkedOn(c.last_checked)}. {c.issuer_checked ? 'In the issuer’s document' : 'Unverified'}
            {!c.issuer_checked && c.source_url ? <Text style={{ color: color.red }} onPress={() => go(c.source_url!)}>: source</Text> : null}</Small>
        </Card>))}
      {!shown.length ? <Small>No card matches. Clear the search or choose a lower limit.</Small> : null}
    </View>
  );
}
