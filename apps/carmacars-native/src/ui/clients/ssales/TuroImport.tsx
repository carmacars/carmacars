import { useState } from 'react';
import { View } from 'react-native';
import { space } from '@/theme';
import { Button, Field } from '@/ui/kit';
import type { ClientComp, ClientProps } from '../types';
import { Msg, useVa } from './parts';

// web features/va/TuroImport.tsx: Turo trips from CSV rows (trip_ref, plate, start, end, gross, turo_fees, extras,
// damage in dollars). Rows that fail are listed. parse and cents are copied from the web file.
const COLS = ['trip_ref', 'plate', 'start', 'end', 'gross', 'turo_fees', 'extras', 'damage'];
function parse(text: string): Array<Record<string, string>> {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const split = (l: string) => l.split(',').map((x) => x.trim().replace(/^"|"$/g, ''));
  const head = split(lines[0]!).map((h) => h.toLowerCase().replace(/\s+/g, '_'));
  const hasHead = head.includes('trip_ref') || head.includes('plate');
  const names = hasHead ? head : COLS;
  return (hasHead ? lines.slice(1) : lines).map((l) => Object.fromEntries(split(l).map((v, i) => [names[i] ?? `c${i}`, v])));
}
const cents = (v: string | undefined) => Math.round(Number(String(v ?? '0').replace(/[$,\s]/g, '')) * 100);

function Import({ ctx }: ClientProps<Record<string, never>>) {
  const va = useVa();
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);
  const run = async () => {
    const rows = parse(text).map((r) => ({ turo_trip_ref: r.trip_ref, plate: r.plate, starts_at: r.start ? new Date(r.start).toISOString() : null, ends_at: r.end ? new Date(r.end).toISOString() : null,
      gross_cents: cents(r.gross), turo_fees_cents: cents(r.turo_fees), company_extras_cents: cents(r.extras), damage_payment_cents: cents(r.damage) }));
    if (!rows.length) { setMsg({ ok: false, text: 'Paste the CSV first.' }); return; }
    setPending(true);
    const r = await va<{ saved: number; errors: Array<{ row: number; ref: string | null; message: string }> }>('turo_trip_import', { rows });
    setPending(false);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: r.data.errors.length === 0, text: `${r.data.saved} saved.${r.data.errors.length ? ' Not saved: ' + r.data.errors.map((x) => `row ${x.row} (${x.ref ?? 'no reference'}): ${x.message}`).join('; ') : ''}` });
    ctx.reload();
  };
  return (
    <View testID="turo-import" style={{ gap: space.sm }}>
      <Field label="CSV rows" multiline numberOfLines={5} value={text} onChangeText={setText} autoCapitalize="none" autoCorrect={false}
        placeholder="trip_ref,plate,start,end,gross,turo_fees,extras,damage" help="Columns: trip_ref, plate, start, end, gross, turo_fees, extras, damage. Amounts in dollars; dates as 2026-09-02 14:00." />
      {msg ? <Msg {...msg} /> : null}
      <Button variant="outline" label={pending ? 'Importing' : 'Import'} busy={pending} onPress={() => void run()} style={{ alignSelf: 'flex-start' }} />
    </View>
  );
}
export const TuroImport: ClientComp<Record<string, never>> = (props) => <Import {...props} />;
