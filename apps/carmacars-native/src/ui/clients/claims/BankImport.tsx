// Mirrors web/src/features/finance/BankImport.tsx: import the CSV or OFX download from RBC online banking (3480).
import { useState } from 'react';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { Appear, Button, Card, Field, H2, P, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import type { ClientComp } from '../types';
import { Pick, Status, pickDoc, textOf, useCall, type Say } from './_ui';
import { bankTotals, money, readBankFile, type BankFile } from './web';

type Result = { repeat?: boolean; account: string; lines_in: number; lines_new: number; lines_duplicate: number; lines_matched: number; lines_unmatched: number };
type Account = { id: string; nickname: string; last4: string; currency: string };
const sha = (s: string) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, s);

// The same payload as the website's importPayload (bank-file.ts), with the phone's own SHA-256 (no Web Crypto here).
async function payload(f: BankFile, i: number, fileText: string, fileName: string, extra: { account_id?: string | null; balance_cents?: number | null; balance_on?: string | null }) {
  const a = f.accounts[i]!;
  const typed = extra.balance_cents !== undefined && extra.balance_cents !== null;
  return {
    account: extra.account_id ? { id: extra.account_id } : { last4: a.last4, hash: a.number ? await sha(`rbc:${a.number}`) : null, currency: a.currency, nickname: null },
    source: f.format === 'ofx' ? 'ofx' : 'csv', file_name: fileName.slice(0, 200), file_sha256: await sha(`${i}:${a.currency}:${fileText}`),
    balance_cents: typed ? extra.balance_cents : a.balance_cents, balance_on: typed ? (extra.balance_on ?? null) : a.balance_on,
    balance_source: typed ? 'typed' : f.format === 'ofx' ? 'ofx' : 'csv', lines: a.lines
  };
}

export const BankImport: ClientComp<{ accounts: Account[]; refresh: string }> = ({ p, ctx }) => {
  const { busy, call } = useCall();
  const [text, setText] = useState('');
  const [file, setFile] = useState<{ name: string; text: string; parsed: BankFile } | null>(null);
  const [which, setWhich] = useState<Record<number, string>>({});
  const [balance, setBalance] = useState('');
  const [balanceOn, setBalanceOn] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<Result[]>([]);
  const [say, setSay] = useState<Say>(null);

  const choose = async () => {
    const f = await pickDoc(['text/csv', 'text/comma-separated-values', 'application/x-ofx', 'application/vnd.intu.qfx', 'text/plain', 'application/octet-stream']);
    if (!f) return;
    if (typeof f === 'string') { setErr(f); return; }
    load(textOf(f.b64), f.name);
  };
  const load = (t: string, name = 'pasted.csv') => {
    setErr(null); setDone([]); setFile(null); setText(t);
    if (!t.trim()) return;
    if (t.length > 5 * 1024 * 1024) { setErr('That file is over 5 MB: download a shorter period.'); return; }
    try {
      const parsed = readBankFile(t);
      setFile({ name, text: t, parsed });
      setWhich(Object.fromEntries(parsed.accounts.map((a, i) => [i, p.accounts.find((k) => k.last4 === a.last4 && k.currency === a.currency)?.id ?? ''])));
    } catch (e) { setErr(e instanceof Error ? e.message : 'This file could not be read.'); }
  };
  const typed = () => { const n = Number(balance.replace(/[$,\s]/g, '')); return balance.trim() && Number.isFinite(n) ? Math.round(n * 100) : null; };
  const run = async () => {
    if (!file) return;
    setErr(null); setSay(null);
    const out: Result[] = [];
    const single = file.parsed.accounts.length === 1;
    for (const [i, a] of file.parsed.accounts.entries()) {
      if (!a.lines.length) continue;
      if (!a.last4 && !which[i]) { setErr('The file does not name the account: choose it first.'); return; }
      const body = await payload(file.parsed, i, file.text, file.name, { account_id: which[i] || null, ...(single && typed() !== null ? { balance_cents: typed(), balance_on: balanceOn || null } : {}) });
      const r = await call<Result>('admin', 'bank_import', body);
      if (!r.ok) { setErr(r.message); return; }
      out.push(r.data);
    }
    setDone(out);
    const n = out.reduce((t, r) => t + r.lines_new, 0);
    setSay({ ok: true, text: n ? `${n} new line(s) imported.` : 'Nothing new: these lines were already in.' });
    ctx.reload();
  };
  return (
    <Appear><Card testID="bank-import">
      <H2>Import from RBC online banking</H2>
      <P>RBC online banking, the account, Download transactions: CSV (or OFX, which also has the balance). The file stays on this computer; only its lines are saved. Importing the same days again adds nothing.</P>
      <Button variant="outline" label="The download (CSV or OFX)" onPress={() => void choose()} testID="bank-import-file" />
      {file ? <Small>{file.name}</Small> : null}
      <Field label="or paste its text" value={text} onChangeText={(t) => load(t)} multiline autoCapitalize="none" autoCorrect={false} testID="bank-import-text" />
      {file ? (
        <View testID="bank-import-preview">
          {file.parsed.accounts.map((a, i) => {
            const s = bankTotals(a.lines);
            return (
              <View key={i}>
                <Small style={{ marginBottom: 8 }}>{a.last4 ? `Account ending ${a.last4}` : 'Account'} ({a.currency}): {s.count} line(s), {s.from ?? ''} to {s.to ?? ''}, in {money(s.in_cents, { cents: true })}, out {money(s.out_cents, { cents: true })}{a.balance_cents !== null ? `, balance ${money(a.balance_cents, { cents: true })} on ${a.balance_on}` : ''}</Small>
                <Pick label="Account" value={which[i] ?? ''} onChange={(v) => setWhich({ ...which, [i]: v })} testID={`bi-acct-${i}`}
                  options={[['', a.last4 ? `New: RBC ${a.currency} ending ${a.last4}` : 'Choose the account'], ...p.accounts.filter((k) => k.currency === a.currency).map((k) => [k.id, `${k.nickname} · ${k.last4}`] as [string, string])]} />
              </View>
            );
          })}
          {file.parsed.accounts.length === 1 && file.parsed.accounts[0]!.balance_cents === null ? (
            <View>
              <Field label="Balance shown in online banking ($)" value={balance} onChangeText={setBalance} keyboardType="decimal-pad" placeholder="Optional" />
              <WhenField label="Balance as at" mode="date" value={balanceOn} onChange={setBalanceOn} />
            </View>
          ) : null}
          {file.parsed.warnings.map((w) => <Small key={w}>{w}</Small>)}
          <Button label={busy ? 'Importing...' : 'Import the lines'} busy={busy} disabled={busy} onPress={() => void run()} testID="bank-import-run" />
        </View>
      ) : null}
      {err ? <View testID="bank-import-error"><Status s={{ ok: false, text: err }} /></View> : null}
      <Status s={say} />
      {done.length ? <View testID="bank-import-done">{done.map((r) => <Small key={r.account}>{r.account}: {r.repeat ? 'this file was already imported' : `${r.lines_new} new, ${r.lines_duplicate} already in, ${r.lines_matched} matched by themselves, ${r.lines_unmatched} to match`}</Small>)}</View> : null}
    </Card></Appear>
  );
};
