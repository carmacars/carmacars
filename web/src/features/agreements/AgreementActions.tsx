'use client';
import { VinScan } from '@/features/vin/VinScan';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { InsurerSelect } from '@/features/insurers/InsurerSelect';
import { agreementFill, agreementMarkSignedScreenshot, agreementOverride, agreementRegenerate, agreementResend, disputePackBuild } from '@/server/actions/agreements';
import { TypedInput } from '@/components/DateInput';
import { MoreMenu, ToolItem, useTool } from '@/features/admin/MoreMenu';

import { WhyDisabled } from '@/components/WhyDisabled';
export interface Missing { key: string; label: string; where: string; required: boolean; driver_id?: string }

// What the agreements print blank, filled in place (migration 0154). Each missing value is one input; Save writes them
// all and the agreements follow (a corrected copy, or a version to sign when it is material).
const INPUT: Record<string, { type: string; hint?: string }> = {
  date_of_birth: { type: 'date' }, licence_expiry: { type: 'date' }, policy_expiry: { type: 'date' }, mobile: { type: 'tel' }, adjuster_phone: { type: 'tel' }
};
export function MissingFields({ booking, missing, refresh, isAdmin, overrides }: { booking: string; missing: Missing[]; refresh: string[]; isAdmin: boolean; overrides: Array<{ at: string; reason: string; by: string | null }> }) {
  const router = useRouter();
  const [vals, setVals] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [reason, setReason] = useState('');
  const [pending, start] = useTransition();
  const fillable = missing.filter((m) => m.where !== 'settings');
  if (!missing.length) return <p className="small fd-line is-ok" data-testid="agreement-complete"><span aria-hidden="true">✓</span> Every field of both agreements is filled.</p>;
  const inputs = (m: Missing): Array<{ name: string; label: string; type: string }> => {
    const leaf = m.key.split('.').pop()!;
    if (leaf === 'address') return [['address_line1', 'Street'], ['city', 'City'], ['province', 'Province'], ['postal_code', 'Postal code']].map(([n, l]) => ({ name: `${m.key}.${n}`, label: `${m.label}: ${l}`, type: 'text' }));
    return [{ name: m.key, label: m.label, type: INPUT[leaf]?.type ?? 'text' }];
  };
  const payload = () => {
    const p: Record<string, unknown> = {}; const drivers: Record<string, Record<string, string>> = {};
    for (const [k, v] of Object.entries(vals)) {
      if (!v.trim()) continue;
      const parts = k.split('.');
      if (parts[0] === 'drivers') { const d = (drivers[parts[1]!] ??= { driver_id: parts[1]! }); d[parts[3] ?? parts[2]!] = v; continue; }
      const group = parts[0]!; const field = parts.length === 3 ? parts[2]! : parts[1]!;
      (p[group] ??= {}) as Record<string, string>;
      (p[group] as Record<string, string>)[field] = v;
    }
    if (Object.keys(drivers).length) p.drivers = Object.values(drivers);
    return p;
  };
  const required = missing.filter((m) => m.required);
  return (
    <div className="stack" data-testid="agreement-missing">
      <p className="small"><b>{required.length ? `${required.length} field${required.length === 1 ? '' : 's'} a claim needs ${required.length === 1 ? 'is' : 'are'} blank` : 'Recommended'}</b>: printed blank until filled.{required.length ? ' Check-in waits for them unless an Admin overrides.' : ''}</p>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await agreementFill(booking, payload(), refresh); setMsg(r.ok ? { ok: true, text: 'Saved. The agreements follow in a moment.' } : { ok: false, text: r.message }); if (r.ok) { setVals({}); router.refresh(); } }); }}>
        <div className="grid-2" style={{ display: 'grid', gap: 'var(--s-2)', gridTemplateColumns: 'repeat(auto-fit, minmax(14rem, 1fr))' }}>
          {fillable.flatMap(inputs).map((f) => f.name === 'coverage.insurer_name'
            // the renter's own insurer: the list of insurers, or Other with its name typed
            ? <div key={f.name} className="field" style={{ margin: 0 }}><label className="label" htmlFor="fill-coverage-insurer-name">{f.label}{missing.find((m) => f.name.startsWith(m.key))?.required ? ' *' : ''}</label>
                <InsurerSelect id="fill-coverage-insurer-name" value={vals[f.name] ?? ''} onChange={(x) => setVals((v) => ({ ...v, [f.name]: x }))} testId="fill-coverage-insurer-name" /></div>
            : <div key={f.name} className="field" style={{ margin: 0 }}><label className="label" htmlFor={`fill-${f.name.replace(/[^a-z0-9]+/gi, '-')}`}>{f.label}{missing.find((m) => f.name.startsWith(m.key))?.required ? ' *' : ''}</label>
              <TypedInput className="input" id={`fill-${f.name.replace(/[^a-z0-9]+/gi, '-')}`} type={f.type} value={vals[f.name] ?? ''} onChange={(e) => setVals((v) => ({ ...v, [f.name]: e.target.value }))} data-testid={`fill-${f.name.replace(/[^a-z0-9]+/gi, '-')}`} />
              {/* REQ-194: the VIN has the camera and photo reader */}
              {f.name === 'vehicle.vin' && <VinScan prefix="fill-vehicle-vin" compact onVin={(vin) => setVals((v) => ({ ...v, [f.name]: vin }))} />}</div>
          )}
        </div>
        {missing.some((m) => m.where === 'settings') && <p className="xs muted">CarmaCars&apos; HST number: Program settings, Company HST number.</p>}
        {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
        {fillable.length > 0 && <button className="btn btn--primary btn--sm" type="submit" disabled={pending} data-testid="agreement-fill">{pending ? 'Saving' : 'Save the missing fields'}</button>}
      </form>
      {isAdmin && required.length > 0 && <form className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)', alignItems: 'end' }} onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await agreementOverride(booking, reason, refresh); setMsg(r.ok ? { ok: true, text: 'The renter may sign, and the check-in may go ahead, without these fields. The reason is on the booking\'s history.' } : { ok: false, text: r.message }); if (r.ok) router.refresh(); }); }}>
        <label className="field" style={{ margin: 0, flex: '1 1 16rem' }}><span className="label">Admin or staff: let the renter sign and check in without them, because</span>
          <input className="input" value={reason} minLength={5} onChange={(e) => setReason(e.target.value)} data-testid="agreement-override-reason" /></label>
        <><button className="btn btn--ghost btn--sm" type="submit" disabled={pending || reason.trim().length < 5} data-testid="agreement-override" aria-describedby="why-agreementactions-63">Override</button><WhyDisabled id="why-agreementactions-63" why={((reason.trim().length < 5)) ? 'Write the reason first (5 characters or more)' : null} /></>
      </form>}
      {overrides.length > 0 && <p className="xs muted">Overridden: {overrides.map((o) => `${o.by ?? 'staff'}, "${o.reason}"`).join('; ')}.</p>}
    </div>
  );
}

export function AgreementActions({ booking, refresh, waiting, finance, disputes, docBase, edit = false, wording = false, blindspot = false }: { booking: string; refresh: string[]; waiting: boolean; finance: boolean; docBase: string;
  disputes: Array<{ id: string; status: string; built_at: string | null; submitted_at: string | null; document_id: string | null; error: string | null }>;
  /** the panels the More menu can open (r32): Edit the agreement, Edit the wording, Type into the Blind Spot agreement */
  edit?: boolean; wording?: boolean; blindspot?: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const editTool = useTool('edit');
  const act = (f: () => Promise<{ ok: true } | { ok: false; message: string }>, ok: string) => start(async () => { const r = await f(); setMsg(r.ok ? { ok: true, text: ok } : { ok: false, text: r.message }); if (r.ok) router.refresh(); });
  const regenerate = () => act(() => agreementRegenerate(booking, refresh), 'The agreements are checked against the booking now.');
  // r32: one primary action (resend the links while a version waits, else Edit the agreement) and the rest behind More
  const primary = waiting
    ? <button className="btn btn--primary btn--sm" type="button" disabled={pending} onClick={() => act(() => agreementResend(booking, refresh), 'The links went again by email and text.')} data-testid="agreement-resend">Resend the signing links</button>
    : edit ? <button className="btn btn--primary btn--sm" type="button" onClick={() => editTool?.show()} data-testid="agreement-edit-open">Edit the agreement</button>
    : <button className="btn btn--primary btn--sm" type="button" disabled={pending} onClick={regenerate} data-testid="agreement-regenerate">Make the agreements again</button>;
  const regenInMenu = waiting || edit;
  return (
    <div className="stack">
      <div className="adm-actions">
        {primary}
        {((waiting && edit) || wording || blindspot || regenInMenu || finance) && <MoreMenu testId="agreement-more">
          {waiting && edit && <ToolItem id="edit">Edit the agreement</ToolItem>}
          {wording && <ToolItem id="wording" testId="agreement-wording-open">Edit the wording</ToolItem>}
          {blindspot && <ToolItem id="blindspot" testId="blindspot-open">Type into the Blind Spot agreement</ToolItem>}
          {regenInMenu && <button className="mm__item" role="menuitem" type="button" disabled={pending} onClick={regenerate} data-testid="agreement-regenerate">Make the agreements again</button>}
          {finance && <button className="mm__item" role="menuitem" type="button" disabled={pending} onClick={() => act(() => disputePackBuild(booking, refresh), 'The evidence pack is being built; it shows here in a minute.')} data-testid="dispute-pack-build">Build the dispute evidence pack</button>}
          {/* r48 FE (3192): the packs for a dispute without a card */}
          {finance && ([['etransfer_cash', 'Dispute pack: e-Transfer or cash renter'], ['insurer', 'Pack for insurer billing'], ['small_claims', 'Small claims court bundle']] as const).map(([v, l]) =>
            <button key={v} className="mm__item" role="menuitem" type="button" disabled={pending} onClick={() => act(() => disputePackBuild(booking, refresh, v), 'The pack is being built; it shows here in a minute.')} data-testid={`dispute-pack-build-${v}`}>{l}</button>)}
        </MoreMenu>}
      </div>
      {/* order: one line for each dispute pack of this booking */ disputes.map((d) => <p key={d.id} className="small" data-testid="dispute-pack">Dispute evidence pack: {d.status}{d.built_at ? `, built ${d.built_at.slice(0, 16).replace('T', ' ')}` : ''}{d.submitted_at ? `, submitted ${d.submitted_at.slice(0, 10)}` : ''}.
        {docBase && d.document_id && <> <a className="link" href={`${docBase}/${d.document_id}`} target="_blank" rel="noreferrer">Download</a></>}
        {d.error && <span className="error"> {d.error}</span>}</p>)}
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
    </div>
  );
}

// Every field the agreements print, with its value, editable by hand (migration 0183), not only what is missing. Only
// what changed is saved; a material change after signing makes a new version to sign, as before. The legal name is an
// Admin's correction.
export interface AgreementCurrent {
  renter?: Record<string, string | null> | null;
  drivers?: Array<{ driver_id: string; role: string; name: string; licence_number: string | null; licence_issuer: string | null; licence_expiry: string | null; licence_class: string | null }>;
  vehicle?: Record<string, string | null> | null;
  coverage?: Record<string, string | number | null> | null;
  insurer?: Record<string, string | null> | null;
}
const GROUPS: Array<{ group: 'renter' | 'vehicle' | 'coverage' | 'insurer'; title: string; fields: Array<[string, string, string?]> }> = [
  { group: 'renter', title: 'Renter', fields: [['legal_name', 'Legal name'], ['date_of_birth', 'Date of birth', 'date'], ['mobile', 'Phone', 'tel'], ['address_line1', 'Street'],
    ['address_line2', 'Unit or line 2'], ['city', 'City'], ['province', 'Province'], ['postal_code', 'Postal code']] },
  { group: 'vehicle', title: 'Car', fields: [['plate', 'Plate'], ['vin', 'VIN'], ['colour', 'Colour'], ['fleet_number', 'Fleet number']] },
  { group: 'coverage', title: 'Renter’s coverage', fields: [['insurer_name', 'Insurer'], ['policy_number', 'Policy number'], ['policy_expiry', 'Policy expiry', 'date'],
    ['card_issuer', 'Card issuer'], ['card_last4', 'Card, last four digits'], ['coverage_provider', 'Card coverage provider']] },
  { group: 'insurer', title: 'Insurer claim', fields: [['claim_number', 'Claim number'], ['adjuster_name', 'Adjuster'], ['adjuster_phone', 'Adjuster phone', 'tel'],
    ['policy_number', 'Policy number'], ['policy_province', 'Policy province'], ['policy_expiry', 'Policy expiry', 'date'], ['insured_vehicle', 'Insured vehicle']] },
];
const DRIVER_FIELDS: Array<[string, string, string?]> = [['licence_number', 'Licence number'], ['licence_issuer', 'Licence issued by'], ['licence_expiry', 'Licence expiry', 'date'], ['licence_class', 'Licence class']];

export function AgreementEditAll({ booking, current, refresh, isAdmin }: { booking: string; current: AgreementCurrent; refresh: string[]; isAdmin: boolean }) {
  const router = useRouter();
  const init: Record<string, string> = {};
  for (const g of GROUPS) for (const [k] of g.fields) { const v = current[g.group]?.[k]; init[`${g.group}.${k}`] = v == null ? '' : String(v); }
  for (const d of current.drivers ?? []) for (const [k] of DRIVER_FIELDS) init[`drivers.${d.driver_id}.${k}`] = (d as unknown as Record<string, string | null>)[k] ?? '';
  const tool = useTool('edit');
  const [openLocal, setOpenLocal] = useState(false);
  const open = tool ? tool.open : openLocal;
  const setOpen = (v: boolean) => { if (tool) { if (v) tool.show(); else tool.hide(); } else setOpenLocal(v); };
  const [vals, setVals] = useState(init);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const field = (name: string, label: string, type = 'text', disabled = false) => name === 'coverage.insurer_name'
    // the renter's own insurer: the list of insurers, or Other with its name typed
    ? <div key={name} className="field" style={{ margin: 0 }}><label className="label" htmlFor="edit-coverage-insurer-name">{label}</label>
        <InsurerSelect id="edit-coverage-insurer-name" value={vals[name] ?? ''} disabled={disabled} onChange={(x) => setVals((v) => ({ ...v, [name]: x }))} testId="edit-coverage-insurer-name" /></div>
    : (
    <div key={name} className="field" style={{ margin: 0 }}><label className="label" htmlFor={`edit-${name.replace(/[^a-z0-9]+/gi, '-')}`}>{label}</label>
      <TypedInput className={name === 'vehicle.vin' ? 'input vin-input' : 'input'} id={`edit-${name.replace(/[^a-z0-9]+/gi, '-')}`} type={type} value={vals[name] ?? ''} disabled={disabled} onChange={(e) => setVals((v) => ({ ...v, [name]: name === 'vehicle.vin' ? e.target.value.toUpperCase() : e.target.value }))} data-testid={`edit-${name.replace(/[^a-z0-9]+/gi, '-')}`} />
      {/* REQ-194: the VIN has the camera and photo reader like every other VIN field */}
      {name === 'vehicle.vin' && !disabled && <VinScan prefix="edit-vehicle-vin" compact onVin={(vin) => setVals((v) => ({ ...v, [name]: vin }))} />}</div>);
  const save = () => start(async () => {
    setMsg(null);
    const p: Record<string, unknown> = {}; const drivers: Record<string, Record<string, string>> = {};
    for (const [k, v] of Object.entries(vals)) {
      if (v.trim() === (init[k] ?? '').trim() || !v.trim()) continue;
      const parts = k.split('.');
      if (parts[0] === 'drivers') { (drivers[parts[1]!] ??= { driver_id: parts[1]! })[parts[2]!] = v.trim(); continue; }
      ((p[parts[0]!] ??= {}) as Record<string, string>)[parts[1]!] = v.trim();
    }
    if (Object.keys(drivers).length) p.drivers = Object.values(drivers);
    if (!Object.keys(p).length) { setMsg({ ok: false, text: 'Nothing changed yet.' }); return; }
    const r = await agreementFill(booking, p, refresh);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: 'Saved. The agreements follow in a moment (a new version to sign when the change is material).' }); setOpen(false); router.refresh();
  });
  if (!open) return tool ? null : <button className="btn btn--ghost btn--sm" type="button" onClick={() => setOpen(true)} data-testid="agreement-edit-open">Edit the agreement</button>;
  const grid = { display: 'grid', gap: 'var(--s-2)', gridTemplateColumns: 'repeat(auto-fit, minmax(14rem, 1fr))' } as const;
  return (
    <div className="stack" data-testid="agreement-edit-all">
      {GROUPS.filter((g) => current[g.group]).map((g) => (
        <fieldset key={g.group} className="stack" style={{ border: 0, padding: 0, margin: 0 }}><legend className="pt-kicker">{g.title}</legend>
          <div style={grid}>{g.fields.map(([k, l, t]) => field(`${g.group}.${k}`, l, t, g.group === 'renter' && k === 'legal_name' && !isAdmin))}</div></fieldset>))}
      {(current.drivers ?? []).map((d) => (
        <fieldset key={d.driver_id} className="stack" style={{ border: 0, padding: 0, margin: 0 }}><legend className="pt-kicker">{d.name} ({d.role === 'renter' ? 'renter' : 'additional driver'})</legend>
          <div style={grid}>{DRIVER_FIELDS.map(([k, l, t]) => field(`drivers.${d.driver_id}.${k}`, l, t))}</div></fieldset>))}
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
      <div className="row"><button className="btn btn--primary btn--sm" type="button" disabled={pending} onClick={save} data-testid="agreement-edit-save">{pending ? 'Saving' : 'Save the agreement'}</button>
        <button className="btn btn--ghost btn--sm" type="button" onClick={() => { setVals(init); setOpen(false); setMsg(null); }}>Cancel</button></div>
    </div>
  );
}

// REQ-838 (6263): an Admin marks the renter's agreement signed from the renter's screenshot (the signing page failed, or
// they sent the signed agreement). The screenshot is kept as evidence; nothing is sent to the renter.
export function MarkSignedFromScreenshot({ booking, refresh }: { booking: string; refresh: string[] }) {
  const router = useRouter();
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <details data-testid="mark-signed-screenshot"><summary className="link small">Mark signed from the renter&apos;s screenshot (Admin)</summary>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); fd.set('booking', booking); fd.set('refresh', refresh.join(','));
        start(async () => { const r = await agreementMarkSignedScreenshot(fd); setMsg(r.ok ? { ok: true, text: 'Marked signed. The screenshot is on the booking\'s history; nothing was sent to the renter.' } : { ok: false, text: r.message }); if (r.ok) router.refresh(); }); }}>
        <p className="xs muted">Only when the renter showed the signed agreement, or the signing page failing, in a screenshot. It is kept with your name and the date.</p>
        <label className="field" style={{ margin: 0 }}><span className="label">The screenshot</span><input className="input" type="file" name="screenshot" accept="image/png,image/jpeg" required data-testid="mark-signed-file" /></label>
        <label className="field" style={{ margin: 0 }}><span className="label">What it shows</span><input className="input" name="note" value={note} minLength={5} onChange={(e) => setNote(e.target.value)} data-testid="mark-signed-note" /></label>
        {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
        <div><button className="btn btn--ghost btn--sm" type="submit" disabled={pending || note.trim().length < 5} data-testid="mark-signed-submit">{pending ? 'Saving' : 'Mark signed'}</button></div>
      </form>
    </details>
  );
}
