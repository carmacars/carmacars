// Mirrors web/src/features/insurance/FaxVersion.tsx: fax one sent version by hand through a free fax site (REQ-694).
import { useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { space } from '@/theme';
import { Appear, Button, Field, Small } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Status, Why, useCall, useFileView, type Say } from './_ui';
import { FAX_SENDER, FREE_FAX_SITE, faxCover } from './web';

function Copy({ label, value, testID }: { label: string; value: string; testID: string }) {
  const [done, setDone] = useState(false);
  return (
    <View style={{ marginBottom: space.sm }}>
      <Small><Text style={{ fontWeight: '700' }}>{label}:</Text> <Text testID={`${testID}-value`} selectable>{value || 'type the number above'}</Text></Small>
      <Button variant="ghost" label={done ? 'Copied' : 'Copy'} disabled={!value} testID={testID} onPress={() => { void Clipboard.setStringAsync(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }} />
    </View>
  );
}

type P = { booking: string; version: number; invoiceId: string; invoiceNumber: string; claim: string | null; kind: 'invoice' | 'estimate'; mayMoney: boolean };
export const FaxVersion: ClientComp<P> = ({ p, ctx }) => {
  const { busy, fn } = useCall();
  const view = useFileView();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const [msg, setMsg] = useState<Say>(null);
  useEffect(() => {
    if (!open) return;
    void fn<{ last_to: string | null }>('claims.faxInfo', { booking: p.booking }).then((r) => { if (r.ok) setTo((t) => t || r.data.last_to || ''); });
  }, [open, p.booking]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p.mayMoney) return null;
  const mark = async () => {
    const r = await fn<{ version: number; to: string }>('claims.faxMarked', { booking: p.booking, to, version: p.version });
    setMsg(r.ok ? { ok: true, text: `Recorded: version ${r.data.version} faxed to ${r.data.to}.` } : { ok: false, text: r.message });
    if (r.ok) ctx.reload();
  };
  return (
    <View testID="ins-fax">
      {!open ? <Button variant="outline" label="Send by fax" onPress={() => setOpen(true)} testID="ins-fax-open" /> : (
        <Appear>
          <Field label="Insurer's fax number" value={to} onChangeText={setTo} keyboardType="phone-pad" placeholder="(416) 555-0123" testID="ins-fax-number" />
          <Button variant="ghost" label="Close" onPress={() => { setOpen(false); setMsg(null); }} />
          <View testID="ins-fax-free">
            <Small style={{ marginVertical: space.sm }}>Send it free by hand: open <Text testID="ins-fax-site" style={{ textDecorationLine: 'underline' }} onPress={() => void Linking.openURL(FREE_FAX_SITE.url)}>{FREE_FAX_SITE.name}</Text> (a few pages a day, free), paste each field, attach the PDF, then press Mark faxed.</Small>
            <Copy label="To (fax number)" value={to.trim()} testID="ins-fax-copy-number" />
            <Copy label="From (name)" value={FAX_SENDER} testID="ins-fax-copy-sender" />
            <Copy label="Cover text" value={faxCover({ kind: p.kind, invoiceNumber: p.invoiceNumber, version: p.version, claim: p.claim })} testID="ins-fax-copy-cover" />
            <Button variant="outline" label="Download the PDF to attach" testID="ins-fax-pdf" onPress={() => void view.open(`/files/insurer_invoice/${p.invoiceId}:v${p.version}?download=1`)} />
            <Button label={busy ? 'Saving' : 'Mark faxed'} busy={busy} disabled={busy || !to.trim()} onPress={() => void mark()} testID="ins-fax-mark" />
            <Why why={!to.trim() && 'Type the fax number first.'} />
          </View>
        </Appear>)}
      <Status s={msg} />
      {view.node}
    </View>
  );
};
