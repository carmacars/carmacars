// Mirrors web/src/features/phone/StaffLine.tsx
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { Button, Field, Notice, Row, Small } from '@/ui/kit';
import { useCall } from './_ui';
import type { ClientComp } from '../types';

interface Line { extension: string | null; status: 'no_number' | 'active' | 'released'; words: string; quo_added: boolean; monthly_cents: number | null; currency: string | null }
type Quote = { ok: true; extension: string; name: string; monthly: string; currency: string; number: string };

export const StaffLine: ClientComp<{ user: string; name: string; line: Line | null; testId: string; /** a number that belongs to nobody waits */ free?: boolean }> = ({ p, ctx }) => {
  const { user, name, line, testId } = p;
  const { busy, fn, call } = useCall();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [msg, setMsg] = useState('');
  const [setting, setSetting] = useState(false);
  const [ext, setExt] = useState(line?.extension ?? '');
  const run = async (body: Record<string, unknown>, after?: (j: Record<string, unknown>) => void) => {
    setMsg('');
    const r = await fn<Record<string, unknown>>('settings.staffLine', { body: { ...body, user_id: user } });
    const j = r.ok ? r.data : { ok: false, message: r.message };
    if (after) after(j);
    else if (j.ok) { setQuote(null); setMsg(String(j.line ?? 'Done.')); ctx.reload(); }
    else setMsg(String(j.message ?? j.error ?? 'Not done.'));
  };
  const saveExt = async () => {
    const r = await call('admin', 'staff_line_set', { user_id: user, extension: ext }, {});
    if (r.ok) { setSetting(false); setMsg('Saved.'); ctx.reload(); } else setMsg(r.message);
  };
  return (
    <View testID={testId}>
      <Small>{`${line ? line.words : 'No extension yet'}${line?.status === 'active' && line.monthly_cents !== null ? ` (${line.currency} ${(line.monthly_cents / 100).toFixed(2)} a month)` : ''}${line?.status === 'active' && !line.quo_added ? ' Add it in Quo' : ''}`}</Small>
      <Row style={{ flexWrap: 'wrap' }}>
        <Button label={line ? 'Change extension' : 'Set extension'} variant="outline" onPress={() => setSetting(!setting)} testID={`${testId}-ext`} />
        {line?.extension && line.status !== 'active' && p.free ? <Button label="Use the free number" variant="outline" busy={busy} testID={`${testId}-reuse`}
          onPress={async () => { const r = await call('admin', 'staff_line_reuse', { user_id: user }); setMsg(r.ok ? 'Given.' : r.message); if (r.ok) ctx.reload(); }} /> : null}
        {line && line.status !== 'active' && !p.free && !quote ? <Button label={busy ? 'Asking Twilio' : 'Get a number'} variant="outline" busy={busy} testID={`${testId}-quote`}
          onPress={() => void run({ action: 'line_quote' }, (j) => (j.ok ? setQuote(j as unknown as Quote) : setMsg(String(j.message ?? j.error ?? 'No price.'))))} /> : null}
        {line?.status === 'active' ? <Button label="Release" variant="outline" busy={busy} testID={`${testId}-release`}
          onPress={() => Alert.alert(`Release ${name}'s number?`, `${line.extension ? `Calls to extension ${line.extension} stop ringing them` : 'Calls to their own number stop'}, and the monthly charge stops.`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Release', style: 'destructive', onPress: () => void run({ action: 'line_release' }) }])} /> : null}
        {line?.status === 'active' && !line.quo_added ? <Button label="Added in Quo" variant="outline" busy={busy} testID={`${testId}-quo`}
          onPress={async () => { const r = await call('admin', 'staff_line_quo_done', { user_id: user, done: true }); setMsg(r.ok ? 'Recorded.' : r.message); if (r.ok) ctx.reload(); }} /> : null}
      </Row>
      {setting ? (
        <View>
          <Field label={`${name}'s extension`} help="Extension (empty: the next free from 1; a Quo menu takes one digit)" placeholder="1" value={ext} onChangeText={setExt} />
          <Button label="Save" busy={busy} onPress={() => void saveExt()} />
        </View>
      ) : null}
      {quote?.ok ? (
        <View>
          <Notice tone="warn" title={`Buy a line for ${quote.name}, extension ${quote.extension}?`}>{`A Canadian local number (${quote.number}) costs ${quote.currency} ${quote.monthly} a month at Twilio, billed to the Twilio account until it is released. Calls to it ring only ${quote.name}'s portal and app.`}</Notice>
          <Row>
            <Button label={busy ? 'Buying' : `Buy for ${quote.currency} ${quote.monthly} a month`} busy={busy} testID={`${testId}-buy`} onPress={() => void run({ action: 'line_buy', confirm: quote.monthly, currency: quote.currency })} />
            <Button label="Cancel" variant="ghost" onPress={() => setQuote(null)} />
          </Row>
        </View>
      ) : null}
      {msg ? <Small>{msg}</Small> : null}
    </View>
  );
};
