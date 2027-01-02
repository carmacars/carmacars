import { stop } from '@/logic/stop';
import { newestFirst } from '@/ui/clients/common/rules';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { Appear, Button, Field } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { when } from '@/logic/format';
import type { ClientComp } from '../types';
import { VinScan } from '../fleet/VinScan';
import { B, Fold, Hint, More, PhotoField, Said, Small, useCall, useRun, useTool, wire, type MoreItem, type Msg, type Picked } from './parts';
import { boxesSavedText, type BoxesSaved } from '../../../../../../web/src/features/agreements/boxes-saved.ts';

// The native counterparts of the booking's Agreement card: MissingFields, AgreementActions, AgreementEditAll and
// MarkSignedFromScreenshot (web: features/agreements/AgreementActions.tsx), AgreementWording, BlindSpotBoxesForm,
// DisputePack (features/disputes) and SendSigningLink (features/handover).

/** One box of an agreement field: a date opens the phone's picker, a phone the phone keypad. */
function Box({ name, label, kind = 'text', value, set, disabled, testID }: { name: string; label: string; kind?: string; value: string; set: (v: string) => void; disabled?: boolean; testID?: string }) {
  if (kind === 'date') return <View pointerEvents={disabled ? 'none' : 'auto'}><WhenField label={label} mode="date" value={value} onChange={set} testID={testID} /></View>;
  const vin = name === 'vehicle.vin';
  return <Field label={label} value={value} editable={!disabled} onChangeText={(x) => set(vin ? x.toUpperCase() : x)} keyboardType={kind === 'tel' ? 'phone-pad' : 'default'} autoCapitalize={vin ? 'characters' : 'sentences'} testID={testID} />;
}
const tid = (n: string, pre: string) => `${pre}-${n.replace(/[^a-z0-9]+/gi, '-')}`;

// ---------------------------------------------------------------- MissingFields
interface Missing { key: string; label: string; where: string; required: boolean; driver_id?: string }
const INPUT: Record<string, string> = { date_of_birth: 'date', licence_expiry: 'date', policy_expiry: 'date', mobile: 'tel', adjuster_phone: 'tel' };
export const MissingFields: ClientComp<{ booking: string; missing: Missing[]; isAdmin: boolean; overrides: Array<{ at: string; reason: string; by: string | null }> }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const [vals, setVals] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<Msg>(null);
  const [reason, setReason] = useState('');
  const [pending, run] = useRun();
  const fillable = p.missing.filter((m) => m.where !== 'settings');
  if (!p.missing.length) return <Small testID="agreement-complete" style={{ color: color.ok }}>✓ Every field of both agreements is filled.</Small>;
  const inputs = (m: Missing) => {
    const leaf = m.key.split('.').pop()!;
    if (leaf === 'address') return [['address_line1', 'Street'], ['city', 'City'], ['province', 'Province'], ['postal_code', 'Postal code']].map(([n, l]) => ({ name: `${m.key}.${n}`, label: `${m.label}: ${l}`, type: 'text' }));
    return [{ name: m.key, label: m.label, type: INPUT[leaf] ?? 'text' }];
  };
  const payload = () => {
    const out: Record<string, unknown> = {}; const drivers: Record<string, Record<string, string>> = {};
    for (const [k, v] of Object.entries(vals)) {
      if (!v.trim()) continue;
      const parts = k.split('.');
      if (parts[0] === 'drivers') { const d = (drivers[parts[1]!] ??= { driver_id: parts[1]! }); d[parts[3] ?? parts[2]!] = v; continue; }
      const group = parts[0]!; const field = parts.length === 3 ? parts[2]! : parts[1]!;
      ((out[group] ??= {}) as Record<string, string>)[field] = v;
    }
    if (Object.keys(drivers).length) out.drivers = Object.values(drivers);
    return out;
  };
  const required = p.missing.filter((m) => m.required);
  return (
    <View testID="agreement-missing">
      <Small style={{ marginBottom: space.sm }}><B>{required.length ? `${required.length} field${required.length === 1 ? '' : 's'} a claim needs ${required.length === 1 ? 'is' : 'are'} blank` : 'Recommended'}</B>: printed blank until filled.{required.length ? ' Check-in waits for them unless an Admin overrides.' : ''}</Small>
      {fillable.flatMap(inputs).map((f) => (
        <Box key={f.name} name={f.name} label={`${f.label}${p.missing.find((m) => f.name.startsWith(m.key))?.required ? ' *' : ''}`} kind={f.type} value={vals[f.name] ?? ''} set={(x) => setVals((v) => ({ ...v, [f.name]: x }))} testID={tid(f.name, 'fill')} />))}
      {p.missing.some((m) => m.where === 'settings') ? <Hint>CarmaCars&apos; HST number: Program settings, Company HST number.</Hint> : null}
      <Said m={msg} />
      {fillable.length > 0 ? <Button label={pending ? 'Saving' : 'Save the missing fields'} busy={pending} testID="agreement-fill"
        onPress={() => run(async () => { const r = await fn('booking.agreementFill', { booking: p.booking, p: payload() }); setMsg(r.ok ? { ok: true, text: 'Saved. The agreements follow in a moment.' } : { ok: false, text: r.message }); if (r.ok) { setVals({}); ctx.reload(); } })} /> : null}
      {p.isAdmin && required.length > 0 ? <>
        <Field label="Admin or staff: let the renter sign and check in without them, because" value={reason} onChangeText={setReason} testID="agreement-override-reason" />
        <Button label="Override" variant="outline" disabled={pending || reason.trim().length < 5} hint={reason.trim().length < 5 ? 'Write the reason first (5 characters or more)' : undefined} testID="agreement-override"
          onPress={() => run(async () => { const r = await fn('booking.agreementOverride', { booking: p.booking, reason }); setMsg(r.ok ? { ok: true, text: 'The renter may sign, and the check-in may go ahead, without these fields. The reason is on the booking\'s history.' } : { ok: false, text: r.message }); if (r.ok) ctx.reload(); })} />
      </> : null}
      {p.overrides.length > 0 ? <Hint>Overridden: {p.overrides.map((o) => `${o.by ?? 'staff'}, "${o.reason}"`).join('; ')}.</Hint> : null}
    </View>
  );
};

// ---------------------------------------------------------------- AgreementActions
type Dispute = { id: string; status: string; built_at: string | null; submitted_at: string | null; document_id: string | null; error: string | null };
export const AgreementActions: ClientComp<{ booking: string; waiting: boolean; finance: boolean; docBase: string; disputes: Dispute[]; edit?: boolean; wording?: boolean; blindspot?: boolean }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useRun();
  const editTool = useTool('edit');
  const { booking, waiting, finance, edit = false, wording = false, blindspot = false } = p;
  const go = (name: string, x: Record<string, unknown>, ok: string) => run(async () => { const r = await fn(name, { booking, ...x }); setMsg(r.ok ? { ok: true, text: ok } : { ok: false, text: r.message }); if (r.ok) ctx.reload(); });
  const regenerate = () => go('booking.agreementRegenerate', {}, 'The agreements are checked against the booking now.');
  const regenInMenu = waiting || edit;
  const items: MoreItem[] = [
    ...(waiting && edit ? [{ label: 'Edit the agreement', tool: 'edit' }] : []),
    ...(wording ? [{ label: 'Edit the wording', tool: 'wording', testID: 'agreement-wording-open' }] : []),
    ...(blindspot ? [{ label: 'Type into the Blind Spot agreement', tool: 'blindspot', testID: 'blindspot-open' }] : []),
    ...(regenInMenu ? [{ label: 'Make the agreements again', onPress: regenerate, disabled: pending, testID: 'agreement-regenerate' }] : []),
    ...(finance ? [{ label: 'Build the dispute evidence pack', onPress: () => go('booking.disputePackBuild', {}, 'The evidence pack is being built; it shows here in a minute.'), disabled: pending, testID: 'dispute-pack-build' },
      ...([['etransfer_cash', 'Dispute pack: e-Transfer or cash renter'], ['insurer', 'Pack for insurer billing'], ['small_claims', 'Small claims court bundle']] as const).map(([v, l]) =>
        ({ label: l, onPress: () => go('booking.disputePackBuild', { variant: v }, 'The pack is being built; it shows here in a minute.'), disabled: pending, testID: `dispute-pack-build-${v}` }))] : [])
  ];
  return (
    <View>
      {waiting ? <Button label="Resend the signing links" busy={pending} onPress={() => go('booking.agreementResend', {}, 'The links went again by email and text.')} testID="agreement-resend" />
        : edit ? <Button label="Edit the agreement" onPress={() => editTool?.show()} testID="agreement-edit-open" />
        : <Button label="Make the agreements again" busy={pending} onPress={regenerate} testID="agreement-regenerate" />}
      {items.length ? <More items={items} testID="agreement-more" /> : null}
      {p.disputes.map((d) => (
        <View key={d.id} testID="dispute-pack" style={{ marginBottom: space.sm }}>
          <Small>Dispute evidence pack: {d.status}{d.built_at ? `, built ${d.built_at.slice(0, 16).replace('T', ' ')}` : ''}{d.submitted_at ? `, submitted ${d.submitted_at.slice(0, 10)}` : ''}.{d.error ? ` ${d.error}` : ''}</Small>
          {p.docBase && d.document_id ? <Button label="Download" variant="outline" onPress={() => ctx.open(`${p.docBase}/${d.document_id}`)} /> : null}
        </View>))}
      <Said m={msg} />
    </View>
  );
};

// ---------------------------------------------------------------- AgreementEditAll
interface AgreementCurrent {
  renter?: Record<string, string | null> | null;
  drivers?: Array<{ driver_id: string; role: string; name: string; licence_number: string | null; licence_issuer: string | null; licence_expiry: string | null; licence_class: string | null }>;
  vehicle?: Record<string, string | null> | null; coverage?: Record<string, string | number | null> | null; insurer?: Record<string, string | null> | null;
}
const GROUPS: Array<{ group: 'renter' | 'vehicle' | 'coverage' | 'insurer'; title: string; fields: Array<[string, string, string?]> }> = [
  { group: 'renter', title: 'Renter', fields: [['legal_name', 'Legal name'], ['date_of_birth', 'Date of birth', 'date'], ['mobile', 'Phone', 'tel'], ['address_line1', 'Street'],
    ['address_line2', 'Unit or line 2'], ['city', 'City'], ['province', 'Province'], ['postal_code', 'Postal code']] },
  { group: 'vehicle', title: 'Car', fields: [['plate', 'Plate'], ['vin', 'VIN'], ['colour', 'Colour'], ['fleet_number', 'Fleet number']] },
  { group: 'coverage', title: 'Renter’s coverage', fields: [['insurer_name', 'Insurer'], ['policy_number', 'Policy number'], ['policy_expiry', 'Policy expiry', 'date'],
    ['card_issuer', 'Card issuer'], ['card_last4', 'Card, last four digits'], ['coverage_provider', 'Card coverage provider']] },
  { group: 'insurer', title: 'Insurer claim', fields: [['claim_number', 'Claim number'], ['adjuster_name', 'Adjuster'], ['adjuster_phone', 'Adjuster phone', 'tel'],
    ['policy_number', 'Policy number'], ['policy_province', 'Policy province'], ['policy_expiry', 'Policy expiry', 'date'], ['insured_vehicle', 'Insured vehicle']] }
];
const DRIVER_FIELDS: Array<[string, string, string?]> = [['licence_number', 'Licence number'], ['licence_issuer', 'Licence issued by'], ['licence_expiry', 'Licence expiry', 'date'], ['licence_class', 'Licence class']];
const Kicker = ({ children }: { children: string }) => <Text style={[type.eyebrow, { color: color.muted, marginTop: space.md, marginBottom: space.sm }]}>{children}</Text>;

export const AgreementEditAll: ClientComp<{ booking: string; current: AgreementCurrent; isAdmin: boolean }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const init: Record<string, string> = {};
  for (const g of GROUPS) for (const [k] of g.fields) { const v = p.current[g.group]?.[k]; init[`${g.group}.${k}`] = v == null ? '' : String(v); }
  for (const d of p.current.drivers ?? []) for (const [k] of DRIVER_FIELDS) init[`drivers.${d.driver_id}.${k}`] = (d as unknown as Record<string, string | null>)[k] ?? '';
  const tool = useTool('edit');
  const [openLocal, setOpenLocal] = useState(false);
  const open = tool ? tool.open : openLocal;
  const setOpen = (v: boolean) => { if (tool) { if (v) tool.show(); else tool.hide(); } else setOpenLocal(v); };
  const [vals, setVals] = useState(init);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useRun();
  const save = () => run(async () => {
    setMsg(null);
    const out: Record<string, unknown> = {}; const drivers: Record<string, Record<string, string>> = {};
    for (const [k, v] of Object.entries(vals)) {
      if (v.trim() === (init[k] ?? '').trim() || !v.trim()) continue;
      const parts = k.split('.');
      if (parts[0] === 'drivers') { (drivers[parts[1]!] ??= { driver_id: parts[1]! })[parts[2]!] = v.trim(); continue; }
      ((out[parts[0]!] ??= {}) as Record<string, string>)[parts[1]!] = v.trim();
    }
    if (Object.keys(drivers).length) out.drivers = Object.values(drivers);
    if (!Object.keys(out).length) { setMsg({ ok: false, text: 'Nothing changed yet.' }); return; }
    const r = await fn('booking.agreementFill', { booking: p.booking, p: out });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: 'Saved. The agreements follow in a moment (a new version to sign when the change is material).' }); setOpen(false); ctx.reload();
  });
  if (!open) return tool ? <Said m={msg} /> : <><Button label="Edit the agreement" variant="outline" onPress={() => setOpen(true)} testID="agreement-edit-open" /><Said m={msg} /></>;
  const box = (name: string, label: string, kind?: string, disabled = false) => <View key={name}><Box name={name} label={label} kind={kind} value={vals[name] ?? ''} disabled={disabled} set={(x) => setVals((v) => ({ ...v, [name]: x }))} testID={tid(name, 'edit')} />
    {/* REQ-194: the VIN by camera or photo, as on the web */}
    {name === 'vehicle.vin' && !disabled ? <VinScan prefix="edit-vehicle-vin" onVin={(vin) => setVals((v) => ({ ...v, [name]: vin }))} /> : null}</View>;
  return (
    <Appear><View testID="agreement-edit-all">
      {GROUPS.filter((g) => p.current[g.group]).map((g) => <View key={g.group}><Kicker>{g.title}</Kicker>{g.fields.map(([k, l, t]) => box(`${g.group}.${k}`, l, t, g.group === 'renter' && k === 'legal_name' && !p.isAdmin))}</View>)}
      {(p.current.drivers ?? []).map((d) => <View key={d.driver_id}><Kicker>{`${d.name} (${d.role === 'renter' ? 'renter' : 'additional driver'})`}</Kicker>{DRIVER_FIELDS.map(([k, l, t]) => box(`drivers.${d.driver_id}.${k}`, l, t))}</View>)}
      <Said m={msg} />
      <Button label={pending ? 'Saving' : 'Save the agreement'} busy={pending} onPress={save} testID="agreement-edit-save" />
      <Button label="Cancel" variant="outline" onPress={() => { setVals(init); setOpen(false); setMsg(null); }} />
    </View></Appear>
  );
};

// ---------------------------------------------------------------- MarkSignedFromScreenshot
export const MarkSignedFromScreenshot: ClientComp<{ booking: string }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const [note, setNote] = useState('');
  const [file, setFile] = useState<Picked | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useRun();
  return (
    <View testID="mark-signed-screenshot">
      <Fold summary="Mark signed from the renter's screenshot (Admin)">
        <Hint>Only when the renter showed the signed agreement, or the signing page failing, in a screenshot. It is kept with your name and the date.</Hint>
        <PhotoField label="The screenshot" file={file} onFile={(f, why) => { setFile(f); if (why) setMsg({ ok: false, text: why }); }} testID="mark-signed-file" />
        <Field label="What it shows" value={note} onChangeText={setNote} testID="mark-signed-note" />
        <Said m={msg} />
        <Button label={pending ? 'Saving' : 'Mark signed'} variant="outline" busy={pending} disabled={note.trim().length < 5 || !file} testID="mark-signed-submit"
          onPress={() => run(async () => { const r = await fn('booking.agreementMarkSigned', { booking: p.booking, note, screenshot: file ? wire(file) : null }); setMsg(r.ok ? { ok: true, text: 'Marked signed. The screenshot is on the booking\'s history; nothing was sent to the renter.' } : { ok: false, text: r.message }); if (r.ok) ctx.reload(); })} />
      </Fold>
    </View>
  );
};

// ---------------------------------------------------------------- AgreementWording
interface WordingClause { code: string; part: string; title: string; removable: boolean; editable: boolean; standard: string }
interface WordingChange { id: string; code: string; action: string; text: string | null; reason: string; at: string; by: string | null }
const ACTION: Record<string, string> = { edit: 'reworded', add: 'written', remove: 'removed', restore: 'back to standard' };
export const AgreementWording: ClientComp<{ booking: string; clauses: WordingClause[]; now: Record<string, { action: string; text: string | null }>; history: WordingChange[] }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const tool = useTool('wording');
  const [openLocal, setOpenLocal] = useState(false);
  const open = tool ? tool.open : openLocal;
  const setOpen = (v: boolean) => { if (tool) { if (v) tool.show(); else tool.hide(); } else setOpenLocal(v); };
  const [code, setCode] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useRun();
  const changed = Object.keys(p.now).length;
  const count = changed > 0 ? <Small testID="agreement-wording-count">{changed} clause{changed === 1 ? '' : 's'} worded for this booking</Small> : null;
  const pick = (c: WordingClause) => { setCode(c.code); setText(p.now[c.code]?.text ?? c.standard); setReason(''); setMsg(null); };
  const save = (action: 'edit' | 'add' | 'remove' | 'restore') => run(async () => {
    if (!code) return;
    const r = await fn<{ agreement: string | null }>('booking.agreementWordingSave', { booking: p.booking, p: { code, action, text: action === 'edit' || action === 'add' ? text : undefined, reason } });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: r.data.agreement === 'completed' ? 'Saved. A new version of the agreement is made for the renter to sign.' : 'Saved. The agreement is made again with this wording.' });
    setCode(null); ctx.reload();
  });
  if (!open && tool) return count;
  if (!open) return <View><Button label="Edit the wording" variant="outline" onPress={() => setOpen(true)} testID="agreement-wording-open" />{count}<Said m={msg} /></View>;
  const c = code ? p.clauses.find((x) => x.code === code) ?? null : null;
  const cur = c ? p.now[c.code] : undefined;
  const isAdd = c?.code === 'additional';
  const short = reason.trim().length < 5;
  return (
    <Appear><View testID="agreement-wording">
      <Hint>CarmaCars&apos; agreement, this booking only (Blind Spot&apos;s form is not changed). Required clauses can be reworded, not removed. After signing, a change is a new version to sign.</Hint>
      {p.clauses.map((x) => (
        <View key={x.code} testID={`wording-clause-${x.code}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48, borderBottomWidth: 1, borderBottomColor: color.line }}>
          <Text style={[type.body, { flex: 1 }]}>{x.title}{!x.removable && x.editable ? <Text style={type.small}> · required</Text> : null}{!x.editable ? <Text style={type.small}> · fixed (the consents the signer ticks)</Text> : null}
            {p.now[x.code] ? <Text style={{ fontFamily: font.semi }}> · {ACTION[p.now[x.code]!.action] ?? p.now[x.code]!.action}</Text> : null}</Text>
          {x.editable ? <Button label={x.code === 'additional' ? (p.now[x.code] ? 'Change' : 'Add') : 'Change'} variant="outline" onPress={() => pick(x)} testID={`wording-pick-${x.code}`} /> : null}
        </View>))}
      {c ? <Appear><View testID="wording-form" style={{ marginTop: space.md }}>
        <Field label={`${c.title}: the text for this booking (**bold** and lines starting with “- ” for a list)`} multiline value={text} onChangeText={setText} style={{ minHeight: 220 }} testID="wording-text" />
        {!isAdd ? <Fold summary="The standard wording"><Small>{c.standard}</Small></Fold> : null}
        <Field label="Why this booking needs it (kept with the change)" value={reason} onChangeText={setReason} testID="wording-reason" />
        <Button label={pending ? 'Saving' : 'Save the wording'} busy={pending} disabled={short || !text.trim()} onPress={() => save(isAdd ? 'add' : 'edit')} testID="wording-save"
          hint={short ? 'Write the reason first (5 characters or more)' : !text.trim() ? 'Type the message first' : undefined} />
        {c.removable && cur?.action !== 'remove' && (isAdd ? !!cur : true) ? <Button label={isAdd ? 'Remove the additional terms' : 'Remove this clause'} variant="outline" disabled={pending || short} onPress={() => save('remove')} testID="wording-remove" hint={short ? 'Write the reason first (5 characters or more)' : undefined} /> : null}
        {cur && !isAdd ? <Button label="Back to the standard wording" variant="outline" disabled={pending || short} onPress={() => save('restore')} testID="wording-restore" hint={short ? 'Write the reason first (5 characters or more)' : undefined} /> : null}
        <Button label="Cancel" variant="outline" onPress={() => setCode(null)} />
      </View></Appear> : null}
      <Said m={msg} />
      {p.history.length > 0 ? <Fold summary={`Wording changes (${p.history.length})`} testID="wording-history">
        {newestFirst(p.history, 'at').map((h) => <Small key={h.id}>{h.at.slice(0, 16).replace('T', ' ')}, {h.by ?? 'an Admin'}: {p.clauses.find((x) => x.code === h.code)?.title ?? h.code} {ACTION[h.action] ?? h.action}. Reason: {h.reason}</Small>)}
      </Fold> : null}
      <Button label="Close" variant="ghost" onPress={() => { setOpen(false); setCode(null); }} />
    </View></Appear>
  );
};

// ---------------------------------------------------------------- BlindSpotBoxesForm
type BoxRow = { box: string; label: string; value: string; typed: boolean; original?: string | null };
export const BlindSpotBoxesForm: ClientComp<{ booking: string; boxes: BoxRow[]; log?: Array<{ box: string; from: string | null; to: string | null; by: string | null; at: string }> }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const { boxes, log = [] } = p;
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(boxes.map((b) => [b.box, b.value])));
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useRun();
  const tool = useTool('blindspot');
  const changed = boxes.filter((b) => (v[b.box] ?? '') !== b.value);
  const save = () => run(async () => {
    const r = await fn<BoxesSaved>('booking.staffDo', { action: 'blindspot_boxes_save', p: { booking: p.booking, boxes: Object.fromEntries(changed.map((b) => [b.box, v[b.box] ?? ''])), originals: Object.fromEntries(changed.filter((b) => !b.typed).map((b) => [b.box, b.value])) } });
    setMsg(r.ok ? boxesSavedText(r.data, (box) => boxes.find((b) => b.box === box)?.label ?? box) : { ok: false, text: r.message });
    if (r.ok) ctx.reload();
  });
  const body = (
    <View testID="blindspot-boxes">
      {tool ? <Text style={[type.eyebrow, { color: color.muted, marginBottom: space.sm }]}>Type into the Blind Spot agreement</Text> : null}
      <Hint>Each box as the form prints it; a saved value is drawn in place of the booking&apos;s; a charge rate also changes the booking. Empty a typed box to go back.</Hint>
      {boxes.map((b) => (
        <View key={b.box}>
          <Field label={`${b.label}${b.typed ? ' (typed)' : ''}`} maxLength={200} value={v[b.box] ?? ''} onChangeText={(x) => setV((s) => ({ ...s, [b.box]: x }))} testID={`bsb-${b.box}`}
            help={b.typed && b.original != null ? `Original: ${b.original || 'empty'}` : undefined} />
        </View>))}
      {log.length > 0 ? <Fold summary={`Edit log (${log.length})`} testID="bsb-log">
        {newestFirst(log, 'at').map((l, k) => <Small key={k}>{boxes.find((b) => b.box === l.box)?.label ?? l.box}: {l.from ?? 'not typed'} to {l.to ?? 'cleared'} · {l.by ?? ''} {new Date(l.at).toLocaleString('en-CA', { timeZone: 'America/Toronto' })}</Small>)}
      </Fold> : null}
      <Said m={msg} />
      <Button label={pending ? 'Saving' : 'Save the corrections'} busy={pending} disabled={!changed.length} hint={!changed.length ? 'Correct at least one box first' : undefined} onPress={save} testID="bsb-save" />
      <Button label="Preview the filled form" variant="outline" onPress={() => ctx.open(`/api/staff/blindspot/${p.booking}`)} testID="bsb-preview" />
      {tool ? <Button label="Close" variant="ghost" onPress={() => tool.hide()} /> : null}
    </View>
  );
  return tool ? <Appear>{body}</Appear> : <Fold summary="Type into the Blind Spot agreement">{body}</Fold>;
};

// ---------------------------------------------------------------- DisputePack
interface DisputePackView {
  booking_id: string; booking_number: string; is_admin: boolean;
  pack: { id: string; status: string; due_at: string | null; built_at: string | null; submitted_at: string | null; document_id: string | null; error: string | null } | null;
  other_ids: Array<{ id: string; whose: string; added_at: string; kind: 'added' | 'driver' }>;
  checklist: Array<{ key: string; label: string; done: boolean }>;
}
export const DisputePack: ClientComp<{ v: DisputePackView; docBase: string }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const v = p.v; const pk = v.pack;
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useRun();
  const [due, setDue] = useState(pk?.due_at ? pk.due_at.slice(0, 10) : '');
  const [whose, setWhose] = useState('');
  const [file, setFile] = useState<Picked | null>(null);
  const done = (r: { ok: boolean; message?: string }, ok: string) => { setMsg(r.ok ? { ok: true, text: ok } : { ok: false, text: r.message ?? '' }); if (r.ok) ctx.reload(); };
  return (
    <View testID="dispute-pack-panel">
      <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>Dispute evidence pack</Text>
      {pk ? <Small testID="dispute-pack-due">{pk.status === 'submitted' ? `Submitted ${stop(when(pk.submitted_at))}` : pk.due_at ? <>Due <B>{stop(when(pk.due_at))}</B> {pk.document_id ? 'Send it to Airwallex, or download it and send it where it goes, then mark it submitted.' : 'It is being built.'}</> : 'No deadline set yet.'}</Small>
        : <Hint>No pack yet. Set the deadline to prepare it.</Hint>}
      {p.docBase && pk?.document_id ? <Button label="Download the pack" variant="outline" onPress={() => ctx.open(`${p.docBase}/${pk.document_id}`)} testID="dispute-pack-download" /> : null}
      <View testID="dispute-pack-checklist" style={{ marginVertical: space.sm }}>
        {v.checklist.map((c) => <Small key={c.key} testID={`dispute-check-${c.key}`} style={c.done ? { color: color.ok } : undefined}>{c.done ? '✓' : '•'} {c.label}{c.done ? '' : ': missing'}</Small>)}
      </View>
      {v.other_ids.length > 0 ? <Small testID="dispute-other-ids">Other IDs: {v.other_ids.map((o) => o.whose).join(', ')}.</Small> : null}
      {pk?.status !== 'submitted' ? <>
        <WhenField label="Evidence deadline" mode="date" value={due} onChange={setDue} testID="dispute-pack-due-input" />
        <Button label={pk ? 'Save the deadline' : 'Prepare the pack'} disabled={pending || !due} hint={!due ? 'Choose the evidence deadline first.' : undefined} testID="dispute-pack-prepare"
          onPress={() => run(async () => done(await fn('booking.disputePackPrepare', { booking: v.booking_id, due: `${due} 23:59 America/Toronto` }), 'Prepared. The pack builds in a minute; the Admins have the To do to submit it.'))} />
        <Field label="Whose ID" value={whose} onChangeText={setWhose} placeholder="Partner: full name" testID="dispute-id-whose" />
        <PhotoField label="Photo of the ID" file={file} onFile={(f, why) => { setFile(f); if (why) setMsg({ ok: false, text: why }); }} testID="dispute-id-file" />
        <Button label="Add the ID" variant="outline" disabled={pending || whose.trim().length < 2 || !file} hint={whose.trim().length < 2 ? 'Say whose ID it is first' : !file ? 'Choose the photo of the ID first' : undefined} testID="dispute-id-add"
          onPress={() => run(async () => { const r = await fn('booking.disputePackAddId', { booking: v.booking_id, whose, file: file ? wire(file) : null }); done(r, 'Added. The pack is built again with it.'); if (r.ok) { setWhose(''); setFile(null); } })} />
        {v.is_admin && pk?.document_id ? <Button label="Send to Airwallex" disabled={pending} testID="dispute-pack-airwallex"
          onPress={() => run(async () => { const r = await fn<{ files: number }>('booking.disputePackSubmitAirwallex', { booking: v.booking_id }); done(r, r.ok ? `Sent to Airwallex with ${r.data.files} photos and IDs, and marked submitted.` : ''); })} /> : null}
        {v.is_admin && pk?.document_id ? <Button label="Mark submitted" variant="outline" disabled={pending} testID="dispute-pack-mark-submitted"
          onPress={() => run(async () => done(await fn('booking.disputePackMarkSubmitted', { booking: v.booking_id }), 'Marked submitted.'))} /> : null}
      </> : null}
      <Said m={msg} />
    </View>
  );
};

// ---------------------------------------------------------------- SendSigningLink
export const SendSigningLink: ClientComp<{ booking: string; mobile: string | null; email: string | null }> = ({ p }) => {
  const { act } = useCall();
  const [pending, run] = useRun();
  const [msg, setMsg] = useState<Msg>(null);
  const send = (channel: 'email' | 'text') => run(async () => {
    const r = await act<{ to?: string; status?: string; sent?: boolean }>('ops', 'signing_link_send', { booking: p.booking, channel });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: channel === 'text' ? (r.data.status === 'skipped' ? `Not texted: ${r.data.to ?? 'the number'} has opted out of texts.` : `Texted to ${r.data.to ?? 'the renter'}.`) : `Emailed to ${r.data.to ?? 'the renter'}.` });
  });
  return (
    <View>
      <Button label="Text the signing link" variant={p.mobile ? 'primary' : 'outline'} disabled={pending || !p.mobile} hint={!p.mobile ? 'Add the renter\'s mobile number first' : undefined} onPress={() => send('text')} testID="sign-link-text" />
      <Button label="Email the signing link" variant={p.mobile ? 'outline' : 'primary'} disabled={pending || !p.email} hint={!p.email ? 'Enter the email address first' : undefined} onPress={() => send('email')} testID="sign-link-email" />
      {!p.mobile ? <Hint>No mobile number on file: email the link.</Hint> : null}
      {msg ? <Small testID="sign-link-result" style={msg.ok ? undefined : { color: color.red }}>{msg.text}</Small> : null}
    </View>
  );
};
