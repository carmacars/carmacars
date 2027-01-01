// Mirrors web/src/features/admin/LegalActions.tsx (Cosigners, InvestmentCountersign).
import { sentence } from '@/logic/words';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Appear, Button, Field, P, Row, Small } from '@/ui/kit';
import { space, type } from '@/theme';
import type { ClientComp } from '../types';
import { ask, fmtWhen, Problem, Sheet, useAct } from './lib';

// The legal review: every Owner named in the Title Schedule signs with their own link; an investment agreement is countersigned here.
interface CosignerRow { id: string; name: string; email: string; status: 'pending' | 'signed'; link_sent_at: string | null; link_sent_count: number; signed_at: string | null }

export const Cosigners: ClientComp<{ ownerId: string; ownerName: string; rows: CosignerRow[]; locked: boolean }> = ({ p, ctx }) => {
  const a = useAct<null>();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  return (
    <View testID="owner-cosigners" style={{ gap: space.sm }}>
      <Small>{p.ownerName} signs in the owner portal. Each other Owner named in the Title Schedule (a co-owner, or the person beside an Owner Corporation) signs with their own link, sent by email when the documents open.</Small>
      {p.rows.length ? p.rows.map((r) => (
        <View key={r.id} testID="cosigner-row" style={{ gap: space.xs }}>
          <Text style={type.small}>{r.name} ({r.email}): {r.status === 'signed' ? `signed ${fmtWhen(r.signed_at)}` : r.link_sent_at ? `link sent ${fmtWhen(r.link_sent_at)}${r.link_sent_count > 1 ? `, ${r.link_sent_count} times` : ''}` : 'link not sent yet (sent when the documents open)'}</Text>
          {r.status === 'pending' ? <Row>
            <Button variant="outline" label="Send the link again" disabled={a.pending} onPress={() => void a.fn('resendCosigner', { ownerId: p.ownerId, id: r.id }, () => ctx.reload())} />
            <Button variant="outline" label="Remove" disabled={a.pending} onPress={() => { setRemoving(r.id); setWhy(''); }} />
          </Row> : null}
          {removing === r.id ? <View style={{ gap: space.sm }}>
            <Field label={`Why is ${r.name} removed?`} value={why} onChangeText={setWhy} />
            <Row><Button label="Remove" disabled={!why.trim()} onPress={() => void a.fn('removeCosigner', { ownerId: p.ownerId, id: r.id, reason: why }, () => { setRemoving(null); ctx.reload(); })} /><Button variant="ghost" label="Cancel" onPress={() => setRemoving(null)} /></Row>
          </View> : null}
        </View>)) : <Small>No other Owner on file.</Small>}
      {!p.locked ? (open ? (
        <Appear><Sheet>
          <Field label="Full legal name" value={name} onChangeText={setName} error={a.err('name')} autoCorrect={false} />
          <Field label="Email" value={email} onChangeText={setEmail} error={a.err('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
          <Row><Button label={a.pending ? 'Adding' : 'Add the Owner'} busy={a.pending} testID="cosigner-add" onPress={() => void a.fn('addCosigner', { ownerId: p.ownerId, fields: { name, email } }, (r) => { if (r.ok) { setOpen(false); setName(''); setEmail(''); ctx.reload(); } })} />
            <Button variant="ghost" label="Cancel" onPress={() => setOpen(false)} /></Row>
        </Sheet></Appear>) : <Button variant="outline" label="Add an Owner" onPress={() => setOpen(true)} testID="cosigner-open" />) : null}
      <Problem res={a.res} />
    </View>
  );
};

interface CountersignRow { agreement_id: string; agreement_number: string; status: string; company_signed_at: string | null; awaiting_countersignature: boolean; signing_officer: string | null; may_countersign: boolean }

export const InvestmentCountersign: ClientComp<{ investorId: string; rows: CountersignRow[] }> = ({ p, ctx }) => {
  const a = useAct<null>();
  if (!p.rows?.length) return null;
  return (
    <View testID="investment-countersign" style={{ gap: space.sm }}>
      {p.rows.map((r) => (
        <View key={r.agreement_id} style={{ gap: space.xs }}>
          {r.awaiting_countersignature ? <>
            <P><Text>Agreement {r.agreement_number}: </Text><Text testID="awaiting-countersignature" style={{ fontWeight: '700' }}>Awaiting countersignature</Text><Text> by the signing officer{r.signing_officer ? ` (${r.signing_officer})` : ''}. It is fully signed only then.</Text></P>
            {r.may_countersign ? <Button label="Countersign" disabled={a.pending} testID="countersign" onPress={async () => {
              if (await ask(`Countersign agreement ${r.agreement_number} for the company${r.signing_officer ? `, as ${r.signing_officer}` : ''}?`, '', 'Countersign')) void a.fn('countersignInvestment', { investorId: p.investorId, agreementId: r.agreement_id }, () => ctx.reload());
            }} /> : null}
          </> : <P><Text testID={r.company_signed_at ? 'countersigned' : undefined}>Agreement {r.agreement_number}: {r.company_signed_at ? `Countersigned on ${sentence(fmtWhen(r.company_signed_at))} Fully signed.` : r.status === 'sent' ? 'Sent to the investor to sign.' : r.status}</Text></P>}
        </View>))}
      <Problem res={a.res} />
    </View>
  );
};
