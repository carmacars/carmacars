import Link from '@/components/Link';
import { Act, type Field } from '@/features/admin/Act';
import { $, Card, Kv, Table, d, t } from '@/features/admin/ui';
import { storage, type Bucket } from '@/integrations/storage';
import { angleLabel } from '@/features/handover/angles';
import type { HandoverReportData, ReportPhoto } from '@/features/handover/types';
import { CheckTools } from './CheckTools';
import { addonFacts, pairPhotos, stageWords, type Place, type ReviewItem, type ReviewView, type Sign } from './model';

// One returned booking's deposit review (release 35 part RR, migration 1010): the pickup and return photos side by side,
// angle by angle; then the seven items, each with what the site already knows (readings, return report, late time, the
// tolls and tickets on the car). Fleet signs each first, then Finance double-checks; Finance also checks the toll operator
// and every ticket place (its official lookup link; none found, or the ticket, logged in Tolls and tickets). Then Finance
// bills what is owed (the charge after the return on Money) or releases the deposit; the database keeps the deposit held
// until both signed every item, unless an Admin releases with the reason.
const RESULT: Array<[string, string]> = [['ok', 'OK, nothing to bill'], ['issue', 'Issue']];
const TICKET_KINDS: Array<[string, string]> = [['parking', 'Parking ticket'], ['camera_offence', 'Camera (speed or red light)'], ['ticket', 'Other ticket'], ['fine', 'Fine'], ['tow', 'Tow'], ['impound', 'Impound']];

function factLines(it: ReviewItem): string[] {
  const f = it.facts as Record<string, unknown>;
  const n = (k: string) => (f[k] === null || f[k] === undefined ? null : Number(f[k]));
  const charged = n('charged_cents') ? `already charged ${$(n('charged_cents'))}` : null;
  switch (it.item) {
    case 'fuel': {
      // 1402: the suggested line (tank x missing fraction x pump price x multiplier, plus the refuelling fee): confirm it here
      const sh = f.shortfall as { working?: string; total_cents?: number } | null | undefined;
      const suggested = n('suggested_cents') ? `Suggested: ${$(n('suggested_cents'))}${sh?.working ? ` (${sh.working})` : ''}` : null;
      return [f.out_pct !== null && f.out_pct !== undefined ? `Fuel ${n('out_pct')}% out, ${f.in_pct ?? 'not read'}% in${n('eighths_short') ? `: ${n('eighths_short')}/8 short` : ''}` : 'No fuel reading', suggested, charged].filter(Boolean) as string[];
    }
    case 'km': return [f.driven !== null && f.driven !== undefined ? `${n('driven')} km driven, ${n('allowance') ?? 0} included${n('over') ? `: ${n('over')} km over` : ''}` : 'No odometer reading', charged].filter(Boolean) as string[];
    case 'damage': { const nw = (f.new as string[] | undefined) ?? []; return [nw.length ? `New at the return: ${nw.join('; ')}` : 'No new damage marked at the return', charged].filter(Boolean) as string[]; }
    case 'late': return [n('minutes') ? `Back ${Math.floor(n('minutes')! / 60)} h ${n('minutes')! % 60} min after the return time` : 'Back on time', charged].filter(Boolean) as string[];
    case 'cleaning': return [f.at_return ? `At the return: ${String(f.at_return).replace(/_/g, ' ')}` : 'Cleanliness not recorded at the return', charged].filter(Boolean) as string[];
    case 'tickets': case 'tolls': {
      const xs = (f.on_car as Array<{ authority: string | null; amount_cents: number; at: string; status: string }> | undefined) ?? [];
      return xs.length ? xs.map((x) => `${x.authority ?? 'Notice'}: ${$(x.amount_cents)} on ${t(x.at)} (${x.status.replace(/_/g, ' ')})`) : [it.item === 'tolls' ? 'No toll notice on the car for these dates yet' : 'No ticket on the car for these dates yet'];
    }    // r35 UX (1108): each add-on that went in the car, with what to charge if it is not back (a suggestion; nothing is charged by itself)
    case 'addons': return addonFacts(f);
  }
}

function signWords(s: Sign | null): string {
  if (!s) return 'Not checked yet';
  return `${s.result === 'ok' ? 'OK' : `Issue${s.amount_cents ? ` ${$(s.amount_cents)}` : ''}`}${s.note ? `: ${s.note}` : ''}${s.photos?.length ? ` (photos ${s.photos.join(', ')})` : ''} · ${s.by ?? 'staff'}, ${t(s.at)}`;
}

export async function ReviewPage({ d: v, report, base, tollsHref, refresh }: { d: ReviewView; report: HandoverReportData | null; base: string; tollsHref: string; refresh: string[] }) {
  const s = await storage();
  const sign = async (p: ReportPhoto | null) => (p ? { ...p, src: await s.signedDownloadUrl(p.bucket as Bucket, p.path, 900).catch(() => null) } : null);
  const out = report?.reports.find((x) => x.kind === 'pickup');
  const back = report?.reports.find((x) => x.kind === 'return');
  const pairs = await Promise.all(pairPhotos(out?.photos ?? [], back?.photos ?? []).map(async (r) => ({ key: r.key, out: await sign(r.out), in: await sign(r.in) })));
  const st = v.state;
  const P = { booking: v.booking_id };
  const fleetFields = (it: ReviewItem): Field[] => [
    { name: 'result', label: 'Result', type: 'select', required: true, options: RESULT, value: it.fleet?.result ?? it.facts.suggest ?? 'ok' },
    { name: 'amount_cents', label: 'Amount to bill (if an issue)', type: 'money', value: it.fleet?.amount_cents ?? undefined, ...(it.item === 'addons' ? { hint: 'Not back? The suggested charge is in What the site knows: type the amount for the add-ons missing.' } : {}) },
    { name: 'note', label: 'What you found (required for an issue)', type: 'textarea', value: it.fleet?.note ?? '' },
    { name: 'photos', label: 'Return photo numbers that show it (for example 3, 7)', type: 'text', value: it.fleet?.photos?.join(', ') ?? '' }];
  const financeFields = (it: ReviewItem): Field[] => [
    { name: 'result', label: it.item === 'tolls' ? 'Toll operator checked' : 'Result', type: 'select', required: true, options: RESULT, value: it.finance?.result ?? it.fleet?.result ?? 'ok' },
    { name: 'amount_cents', label: 'Amount to bill (if an issue)', type: 'money', value: it.finance?.amount_cents ?? it.fleet?.amount_cents ?? undefined },
    { name: 'note', label: it.item === 'tolls' ? 'What the toll operator shows (required for an issue)' : 'Your note (required for an issue)', type: 'textarea', value: it.finance?.note ?? '' }];
  const done = st?.stage === 'done';
  // the count is on the card's chip and the places are in the table below: neither is listed twice
  // a search counts only from 5 business days after the return, so a place can read "None found" and still hold the deposit
  const blockerWords = (l: string, places: boolean) => l.replace(/^(The deposit review is not finished):.*/, '$1')
    .replace(/^Tickets are not checked yet:.*/, (all) => (places ? 'Tickets: a search counts from 5 business days after the return (see the places below)' : all));
  const byNumber = (r: Place) => !!v.number_places?.includes(r.key);
  const numberLeft = v.places.filter((r) => byNumber(r) && !r.check);
  return (
    <div className="stack-lg" data-testid="deposit-review" data-guide="deposit-review">
      <Card title="Where it stands" testId="dr-state" guide="dr-state" aside={<span className={`adm-b ${done ? '' : 'adm-b--amber'}`}>{stageWords(st)}</span>}>
        <Kv rows={[['Car', `${v.vehicle}${v.plate ? ` · ${v.plate}` : ''}`], ['Renter', v.renter ?? ''], ['Out', t(v.pickup_at)], ['Due back', t(v.return_at)], ['Back', v.checked_in_at ? t(v.checked_in_at) : 'not yet'],
          ['Deposit', v.deposit ? `${$(v.deposit.amount_cents)} ${v.deposit.status}${v.deposit.released_cents ? `, ${$(v.deposit.released_cents)} released` : ''}${v.deposit.held_back_cents ? `, ${$(v.deposit.held_back_cents)} held back` : ''}` : 'none'],
          ['Promised back by', v.deposit?.release_due_on ? d(v.deposit.release_due_on) : ''], ['Tolls and tickets window ends', v.toll_window_ends_on ? d(v.toll_window_ends_on) : '']]} />
        {!v.exists && <p className="small muted">This booking has no deposit review (no deposit, an Owner Booking, or returned before the review started).</p>}
        {v.blockers.length > 0 && <div className="alert alert--warn" role="status" data-testid="dr-blockers"><span>The deposit stays held: {v.blockers.map((b) => blockerWords(b.label, v.may.finance)).join('; ')}.{v.may.admin ? ' As an Admin you can release it on Money with the reason.' : ''}</span></div>}
        <p className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}>
          <Link prefetch={false} className="btn btn--ghost btn--sm" href={`${base}/report`}>Photo report</Link>
          {v.may.finance && <Link prefetch={false} className="btn btn--primary btn--sm" href={`${base}?tab=money`} data-testid="dr-money" data-guide="dr-money">{done ? 'Bill or release on Money' : 'Money'}</Link>}
          {v.may.finance && <Link prefetch={false} className="btn btn--ghost btn--sm" href={tollsHref}>Tolls and tickets</Link>}
        </p>
      </Card>

      {(v.messages?.length ?? 0) > 0 && <Card title="Damage in the messages" testId="dr-messages" guide="dr-messages" aside={<span className="adm-b adm-b--amber">holds the deposit</span>}>
        <ul className="stack-xs">{/* order: as the conversation went */ v.messages!.map((m) => (
          <li key={m.source} className="small wrap"><b>{m.by === 'renter' ? 'Renter' : 'Our side'}</b>, {m.channel}, {t(m.at)}: &ldquo;{m.words}&rdquo;</li>))}</ul>
        {(v.may.fleet || v.may.admin) && <Act ops action="deposit_message_clear" payload={{ ...P, sources: v.messages!.map((m) => m.source) }} label="Not damage to charge" variant="primary" testId="dr-messages-clear"
          fields={[{ name: 'note', label: 'Why it is not damage to charge', type: 'textarea', required: true, hint: 'If it is damage, open an incident on the booking instead.' }]} refresh={refresh} done="Checked." />}
      </Card>}

      {v.exists && <Card title="The checklist" testId="dr-items" guide="dr-items">
        <p className="small muted">Fleet checks each item first, then Finance double-checks it. An issue needs a note; put the amount to bill when you know it.</p>
        {(['fleet', 'finance'] as const).map((side) => {
          const fine = v.fine?.[side] ?? [];
          return fine.length > 1 && <div key={side} className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}>
            <Act ops action="deposit_review_sign" payload={{ ...P, side, items: fine }} label={`These are fine: sign ${fine.length} items${v.may.admin ? ` for ${side === 'fleet' ? 'Fleet' : 'Finance'}` : ''}`} variant="primary" testId={`dr-sign-fine-${side}`} refresh={refresh} done="Signed." />
            <span className="small">{v.items.filter((r) => fine.includes(r.item)).map((r) => r.label).join(', ')}</span>
          </div>;
        })}
        <Table<ReviewItem & Record<string, unknown>> order="the checks in the order they are done" rows={v.items as Array<ReviewItem & Record<string, unknown>>} rowKey={(r) => r.item} cols={[
          { key: 'label', label: 'Item', render: (r) => <b>{r.label}</b> },
          { key: 'facts', label: 'What the site knows', className: 'wrap', render: (r) => <span className="small">{factLines(r).join('. ')}{r.facts.suggest === 'issue' ? <> <span className="adm-b adm-b--amber">check</span></> : null}</span> },
          { key: 'fleet', label: 'Fleet', className: 'wrap', render: (r) => <span className="stack-xs" data-guide={v.may.fleet && !r.finance && !r.fleet ? 'dr-todo' : undefined}><span className="small" data-testid={`dr-fleet-${r.item}`}>{signWords(r.fleet)}</span>
            {' '}
            {v.may.fleet && !r.finance && <Act ops action="deposit_review_sign" payload={{ ...P, side: 'fleet', item: r.item }} label={r.fleet ? 'Change' : 'Sign'} variant={r.fleet ? 'quiet' : 'primary'}
              testId={`dr-sign-fleet-${r.item}`} fields={fleetFields(r)} refresh={refresh} done="Signed." />}</span> },
          { key: 'finance', label: 'Finance', className: 'wrap', render: (r) => <span className="stack-xs" data-guide={v.may.finance && r.fleet && !r.finance && (v.may.admin || !r.fleet_by_me) ? 'dr-todo' : undefined}><span className="small" data-testid={`dr-finance-${r.item}`}>{signWords(r.finance)}</span>
            {' '}
            {v.may.finance && r.fleet && (v.may.admin || !r.fleet_by_me) && <Act ops action="deposit_review_sign" payload={{ ...P, side: 'finance', item: r.item }} label={r.finance ? 'Change' : 'Double-check'} variant={r.finance ? 'quiet' : 'primary'}
              testId={`dr-sign-finance-${r.item}`} fields={financeFields(r)} refresh={refresh} done="Checked." />}</span> }]} />
      </Card>}

      {v.exists && v.may.finance && <Card title="Tolls and tickets: Finance checks each place" testId="dr-places" guide="dr-places">
        <CheckTools rin={v.rin} tollUrl={v.toll_url} places={[]} readHref={`${tollsHref}/read`} settingsHref={v.may.admin && tollsHref.startsWith('/admin') ? '/admin/settings/program' : null} />
        <p className="small">1. Highway tolls: <a className="link" href={v.toll_url} target="_blank" rel="noreferrer" data-testid="dr-toll-link">open the 407 ETR account</a>, search plate <b>{v.plate ?? 'unknown'}</b> for {d(v.pickup_at)} to {d(v.checked_in_at ?? v.return_at)}, upload any statement, then double-check the Highway tolls item above.</p>
        <p className="small">2. Tickets: open each place, search the plate for the same dates, and record it below. For a ticket, upload a screenshot, then mark A ticket.</p>
        {numberLeft.length > 0 && <div className="row"><Act ops action="deposit_review_ticket" payload={{ ...P, result: 'number_only' }} label={`Record ${numberLeft.length} that need a ticket number`} testId="dr-number-only" refresh={refresh} done="Recorded." /></div>}
        <Table<Place & Record<string, unknown>> order="the places to check, in order" rows={v.places as Array<Place & Record<string, unknown>>} rowKey={(r) => r.key} cols={[
          { key: 'name', label: 'Place', render: (r) => <a className="btn btn--ghost btn--sm" href={r.url} target="_blank" rel="noreferrer" data-testid={`dr-open-${r.key}`}>{r.name}</a> },
          { key: 'check', label: 'Found', className: 'wrap', render: (r) => r.check ? <span className="small" data-testid={`dr-place-${r.key}`}>{r.check.result === 'ticket' ? 'A ticket (logged)' : r.check.result === 'number_only' ? 'Needs a ticket number, not searched' : 'None found'}{r.check.note ? `: ${r.check.note}` : ''} · {r.check.by ?? ''}, {t(r.check.at)}</span> : <span className="small muted">{byNumber(r) ? 'can only be searched with a ticket number' : 'not checked'}</span> },
          { key: 'act', label: '', render: (r) => r.check?.result === 'ticket' ? <Link prefetch={false} className="link small" href={tollsHref}>Open in Tolls and tickets</Link> : <span className="adm-actions" data-guide={r.check ? undefined : 'dr-place-todo'}>
            {!byNumber(r) && <Act ops action="deposit_review_ticket" payload={{ ...P, place: r.key, result: 'none_found' }} label="None found" testId={`dr-none-${r.key}`} refresh={refresh} done="Recorded." />}
            <Act ops action="deposit_review_ticket" payload={{ ...P, place: r.key, result: 'ticket' }} label="A ticket" testId={`dr-ticket-${r.key}`} refresh={refresh} done="Logged."
              fields={[{ name: 'kind', label: 'Kind', type: 'select', required: true, options: TICKET_KINDS, value: 'parking' }, { name: 'amount_cents', label: 'Amount', type: 'money', required: true },
                { name: 'occurred_at', label: 'When it happened', type: 'datetime', required: true }, { name: 'notice_number', label: 'Notice number', type: 'text' }, { name: 'note', label: 'Note', type: 'textarea' }]} /></span> }]} />
      </Card>}

      <Card title="Pickup and return, angle by angle" testId="dr-photos">
        {pairs.length === 0 ? <p className="pt-empty">No photos yet.</p> : <ul className="stack" style={{ listStyle: 'none', padding: 0 }}>
          {/* order: the photos side by side */ pairs.map((r) => (
            <li key={r.key}>
              <p className="small"><b>{r.key.startsWith('damage:') ? `Damage ${r.key.slice(7)}` : angleLabel((r.in ?? r.out)?.angle ?? (r.in ?? r.out)?.shot)}</b></p>
              <div className="hr-dashes">
                {/* order: pickup, then return */ [['Pickup', r.out], ['Return', r.in]].map(([lbl, p]) => {
                  const ph = p as (ReportPhoto & { src: string | null }) | null;
                  return (<figure className="hr-dash" key={lbl as string}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- signed private photo */}
                    {ph?.src ? <a href={ph.src} target="_blank" rel="noreferrer"><img src={ph.src} alt={`${lbl as string}: ${angleLabel(ph.angle ?? ph.shot)}`} loading="lazy" decoding="async" width={320} height={213} /></a> : <span className="small muted">No {String(lbl).toLowerCase()} photo</span>}
                    <figcaption className="xs">{lbl as string}{ph ? ` · photo ${ph.seq}${ph.taken_at ? ` · ${t(ph.taken_at)}` : ''}` : ''}</figcaption>
                  </figure>);
                })}
              </div>
            </li>))}
        </ul>}
      </Card>
    </div>
  );
}
