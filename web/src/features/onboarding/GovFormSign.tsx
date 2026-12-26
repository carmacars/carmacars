'use client';
import { dateClockTo } from '@/lib/clock';
import { useMemo, useState } from 'react';
import { GOV_SIGN } from '@/features/app-words/owner-docs';
import { PackageSignForm, type PackageInput, type PackageResult } from '@/features/signing/PackageSignForm';
import type { EsignDoc } from '@/features/signing/types';
import type { Spec } from '@/features/official-forms/fill';
import Link from '@/components/Link';
import { readableMissing } from './missing';
import { GovFormPreview } from './GovFormPreview';
import { needsSignature, signBadge, type SignState } from './sign-state';

// The owner signs each government form that applies to a car (r35, 1000). Each form is shown as the official PDF with its
// boxes filled; the owner checks it and confirms it, one by one; then the signing steps of every signature on the site
// (the reading, the consents, the drawn signature) record one signature per form, with the date, IP address and device.
// The signature is never put on the official PDF: it is kept with us beside the form, and the printed form is still signed
// in ink at the registry.
export interface SignForm {
  fill: string; form_code: string; title: string | null; sha256: string; state: SignState; signable: boolean; official: boolean; missing: string[];
  signed_at: string | null; field_values: Record<string, string | null>; field_map: Record<string, Spec | string>; data_sheet: Array<{ label: string; value: string | null }>;
}
const when = (iso: string) => dateClockTo(iso);
const nameOf = (f: SignForm) => `${f.form_code}${f.title ? `: ${f.title.replace(f.form_code, '').replace(/^[\s:,-]+/, '')}` : ''}`;

export function GovFormSign({ forms, vehicle, signerName, action }: { forms: SignForm[]; vehicle: string; signerName: string; action: (specs: Array<{ fill: string; sha: string; title: string }>, input: PackageInput) => Promise<PackageResult> }) {
  const todo = useMemo(() => forms.filter((f) => needsSignature(f.state, f.signable)), [forms]);
  const settled = forms.every((f) => f.state === 'signed' || f.state === 'ink');
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const all = todo.length > 0 && todo.every((f) => checked[f.fill]);
  const docs: EsignDoc[] = todo.map((f) => ({ kind: 'govform', ref: f.fill, sha: f.sha256, title: nameOf(f) }));
  const specs = todo.map((f) => ({ fill: f.fill, sha: f.sha256, title: nameOf(f) }));
  return (
    <div className="gf-sign" data-testid="gov-form-sign">
      {/* order: the forms to sign, in form order */ forms.map((f) => {
        const b = signBadge(f.state, f.signable);
        const mine = needsSignature(f.state, f.signable);
        return (
          <section key={f.fill} className="pt-card stack" aria-labelledby={`gfs-${f.fill}`} data-testid="gov-form-sign-card" data-code={f.form_code} data-state={f.state}>
            <div className="pt-card__head"><h2 className="d4" id={`gfs-${f.fill}`}>{nameOf(f)}</h2>{b && <span className={`badge ${b.tone === 'todo' || b.tone === 'warn' ? 'badge--red' : 'badge--outline'}`} data-testid="gov-form-sign-badge">{b.text}</span>}</div>
            {f.state === 'signed' && f.signed_at && <p className="small">{GOV_SIGN.signedOn(when(f.signed_at))}</p>}
            {f.state === 'changed' && <p className="small" data-testid="gov-form-sign-changed">{GOV_SIGN.changed}</p>}
            {!f.signable && f.state !== 'ink' && <p className="small">{GOV_SIGN.notSignable(readableMissing(f.missing))}</p>}
            {f.state === 'ink' && <p className="small">{GOV_SIGN.ink}</p>}
            <GovFormPreview fill={f.fill} formCode={f.form_code} official={f.official} fieldValues={f.field_values} fieldMap={f.field_map} dataSheet={f.data_sheet} />
            {mine && <label className="check"><input type="checkbox" checked={!!checked[f.fill]} onChange={(e) => setChecked((x) => ({ ...x, [f.fill]: e.target.checked }))} data-testid="gov-form-checked" />
              <span>{GOV_SIGN.checked(f.form_code)}</span></label>}
          </section>);
      })}
      {forms.some((f) => !f.signable && f.missing.includes('Plate')) && <Link prefetch={false} className="btn btn--primary" href={`/owner/vehicles/${vehicle}#plate`} data-testid="gov-form-plate">{GOV_SIGN.addPlate}</Link>}
      {todo.length === 0 && !settled && <p className="small muted" data-testid="gov-form-none-yet">{GOV_SIGN.noneYet}</p>}
      {settled && <p className="alert alert--ok" role="status" data-testid="gov-form-all-signed"><span>{GOV_SIGN.allSigned}</span></p>}
      {todo.length > 0 && !all && <p className="small muted" data-testid="gov-form-check-first">{GOV_SIGN.checkFirst}</p>}
      {all && (
        <section className="pt-card stack" aria-labelledby="gfs-sign" data-testid="gov-form-sign-box">
          <h2 className="d4" id="gfs-sign">{GOV_SIGN.boxTitle(todo.length)}</h2>
          <PackageSignForm docs={docs.map((d) => ({ key: d.ref, title: d.title }))} signerName={signerName} esign={{ kind: 'documents', docs, role: 'owner' }}
            consent={GOV_SIGN.consent(specs.map((s) => s.title))}
            button={GOV_SIGN.button(todo.length)} action={(input) => action(specs, input)} testId="gov-form-sign-form" />
        </section>)}
    </div>
  );
}
