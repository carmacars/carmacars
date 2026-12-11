import 'server-only';
import { money, pct } from '@/lib/format';
import { photoUrl } from '@/lib/photo';
import type { Photo } from '@/lib/types';
import { when } from '@/features/agreement/model';
import { day, monthOf } from '@/features/owner/Blocks';
import { amountText, viewOf, type Live, type MonthCar, type MonthStat } from '@/features/owner/insights';
import { debitLine, invoiceStatus, invoiceTitle, MODE_LABEL, ONBOARDING_STATUS, type FleetLeaseView, type OwnerBooking, type OwnerInvoiceRow, type OwnerVehicle } from '@/features/owner/types';
import { basisLine, monthShort, pctOf, totals, type OwnerForecast } from '@/features/owner/forecast';
import { ownerPath, type SignStatus } from '@/features/owner-path/path';
import { actionFor, daysWords, progressLine, waitsOn, type Stages } from '@/features/owner-stages/model';
import { baseFor, carSteps, ownerStep, STATE_TEXT, type Overview, type Step } from '@/features/onboarding/steps';
import { STATUS_LABEL, type OwnerHistory } from '@/features/maintenance/model';
import { CARS, HOME } from '@/features/app-words/owner-cars';
import type { CarCard, ChecklistView, CheckStep, ComingView, FleetLeaseView as FleetView, ForecastView, InvoiceView, MonthView, PathView, PhotoView, Pill, StagesView } from '@/features/app-words/owner-cars-view';

// The owner portal's parts as the app draws them (REQ-844 slice 4): each built with the website's own pure rules (the
// same functions the web components call), so the words and the sums are one copy. Display only.
const cents = (c: number) => money(c, { cents: true });
const est = (c: number) => money(Math.round(c / 100) * 100);
const WAITS: Record<string, string> = { owner: 'Waiting on you', carmacars: 'With our team', field: 'With our field team', fleet: 'With our fleet team' };

export const photoView = (p: Photo | null | undefined): PhotoView | null => (p ? { url: photoUrl(p.path), alt: p.alt ?? null } : null);
export const pillOf = (l: Live | undefined, fallback: string): Pill => ({ label: l?.label ?? fallback, tone: l?.tone ?? 'muted' });
const statusWord = (v: OwnerVehicle) => (v.onboarding_status && v.onboarding_status !== 'enrolled' ? ONBOARDING_STATUS[v.onboarding_status] ?? v.onboarding_status : v.status.replace(/_/g, ' '));

/** The owner pipeline (owner-stages/StageTracker.tsx), the owner's view. */
export function stagesView(d: Stages | null, title: string, only?: string): StagesView | null {
  if (!d) return null;
  const cars = d.cars.filter((c) => !only || c.vehicle_id === only);
  if (!cars.length) return null;
  return {
    title, intro: 'Each car, step by step: the one thing to do now, what to bring and how long it takes.',
    cars: cars.map((t) => {
      const c = t.current;
      const a = c ? actionFor(c, 'owner') : null;
      return {
        vehicle_id: t.vehicle_id, name: t.name, plate: t.plate, route: t.route_label,
        progress: `${progressLine(t, 'owner')}${c && t.days_in_stage !== null ? ` In this step ${daysWords(t.days_in_stage)}.` : ''}`,
        now: c ? {
          kicker: waitsOn(c.actor, 'owner'), label: c.label, mine: c.actor === 'owner', blockers: c.blockers, wait: a ? null : c.owner_text,
          bring: c.bring, where: c.where, whereUrl: c.where_url, expected: c.expected, feesPayer: t.fees_payer, finderUrl: a?.href ?? d.finder_url,
          action: a ? { label: c.code === 'documents' && a.href && !a.external ? 'Upload now' : `${a.label}${a.external && a.provider ? ` with ${a.provider}` : ''}`, href: a.href ?? null, external: !!a.external,
            op: a.op === 'appointment' || a.op === 'visited' ? a.op : null } : null,
          items: c.items.map((i) => ({ label: `${i.label}${i.state === 'waiting' ? ' (being checked)' : i.state === 'rejected' ? ' (not accepted)' : ''}`, done: i.done }))
        } : null,
        steps: t.stages.map((s) => ({ key: s.code, label: s.label, state: s.state === 'current' ? 'now' as const : s.state === 'todo' ? 'later' as const : 'done' as const, skipped: s.state === 'not_needed',
          yours: s.state === 'current' && s.actor === 'owner',
          hint: [s.state === 'current' ? s.owner_text : null, s.state === 'not_needed' ? 'Not needed for this car.' : null, s.override ? `Set by an Admin: ${s.override.note}` : null,
            s.state !== 'done' ? `Expected: ${s.expected}` : null].filter(Boolean).join(' ') || null }))
      };
    })
  };
}

/** Sign first, then cars (owner-path/OwnerPath.tsx). */
export function pathView(sign: SignStatus | null): PathView | null {
  const p = sign ? ownerPath(sign) : null;
  if (!p || !p.current) return null;
  return { kicker: `Step ${p.done + 1} of ${p.steps.length}`, label: p.current.label, note: p.current.note, action: p.current.action,
    steps: p.steps.map((s) => ({ key: s.code, label: s.label, state: s.state === 'done' ? 'done' : s.state === 'current' ? 'now' : 'later', hint: s.note, yours: s.state === 'current' && !!s.action })) };
}

const checkStep = (s: Step): CheckStep => ({ code: s.code, label: s.label, state: s.state, stateText: STATE_TEXT[s.state], why: [s.state === 'blocked' ? 'Blocked.' : s.waiting, s.why].filter(Boolean).join(' ') || null,
  action: s.action?.href ? { label: s.action.label, href: s.action.href } : null });
/** The Onboarding checklist (onboarding/OnboardingChecklist.tsx), the owner's view. */
export function checklistView(o: Overview | null, title: string, only?: string): ChecklistView | null {
  if (!o) return null;
  const b = baseFor(o.viewer, o.owner.id);
  const cars = o.cars.filter((c) => !only || c.vehicle_id === only);
  return {
    title, intro: 'What is done, what is next and who it waits on. The button on a step is the one thing to do for it.',
    me: only ? null : checkStep(ownerStep(o, b)), none: cars.length ? null : 'Every car of yours is on the road: nothing left to do here.',
    cars: cars.map((c) => {
      const s = carSteps(c, o, b);
      return { vehicle_id: c.vehicle_id, name: c.name, plate: c.plate, steps: s.steps.map(checkStep),
        progress: `${s.done} of ${s.total} done.${s.next ? ` Next: ${s.next.label}${s.next.waiting ? ` (${s.next.waiting.toLowerCase()})` : ''}.` : ' Nothing waiting.'}` };
    })
  };
}

/** One car's card (owner/Blocks.tsx VehicleCard, compact). */
export function carCard(v: OwnerVehicle, x: { trackers: boolean; photo?: Photo | null; live?: Live; month?: MonthCar | null; next?: OwnerBooking | null; service?: OwnerHistory | null }): CarCard {
  const status = statusWord(v);
  const enrolled = !!x.live && x.live.key !== 'onboarding';
  const meta = [v.plate, MODE_LABEL[v.management_mode] ?? v.management_mode,
    v.insurance_fee_cents !== null ? (x.trackers ? `${money(v.insurance_fee_cents)} insurance, ${money(v.tracker_fee_cents)} tracker a month` : `${money(v.insurance_fee_cents)} insurance a month`) : null,
    v.revenue_share_bps !== null && v.management_mode !== 'self_managed' ? `${pct(v.revenue_share_bps)} Revenue Share` : null].filter(Boolean).join(' · ');
  return {
    vehicle_id: v.vehicle_id, name: v.name, photo: photoView(x.photo), pill: pillOf(x.live, status), badge: x.live?.key === 'onboarding' ? status : null, meta,
    month: enrolled && x.month ? { days: x.month.days, bookings: x.month.bookings, rental: money(x.month.rental_cents) } : null,
    next: enrolled && x.next ? { lead: x.next.status === 'on_rent' ? CARS.onRentUntil : CARS.nextBooking, when: when(x.next.status === 'on_rent' ? x.next.return_at : x.next.pickup_at) } : null,
    noNext: enrolled && x.next === null,
    km: enrolled ? kmLines(x.service ?? null) : [],
    step: v.next ? { mine: v.next.waits_on === 'owner', title: `${v.next.waits_on === 'owner' ? CARS.yourNextStep : CARS.nextStep}: ${v.next.item}`, action: v.next.action, waits: WAITS[v.next.waits_on] ?? v.next.waits_on } : null,
    everyStep: !!v.checklist
  };
}

/** The kilometres and next service (maintenance/OwnerKm.tsx). */
export function kmLines(h: OwnerHistory | null): string[] {
  if (!h || (!h.km && !h.next)) return [];
  const out: string[] = [];
  if (h.km) out.push(`Kilometres: ${h.km.toLocaleString('en-CA')} km${h.km_on ? ` (read ${day(h.km_on)})` : ''}`);
  const n = h.next;
  if (n) {
    const w = [n.km_left != null ? (n.km_left <= 0 ? `${Math.abs(n.km_left).toLocaleString('en-CA')} km over` : `in ${n.km_left.toLocaleString('en-CA')} km`) : null, n.due_on ? `by ${day(n.due_on)}` : null].filter(Boolean).join(n.km_left != null && n.due_on ? ' or ' : '');
    out.push(`Next service: ${n.label}${w ? ` ${w}` : ''} (${n.status === 'ok' ? 'OK' : STATUS_LABEL[n.status]})`);
  }
  return out;
}

/** An invoice row (owner/Blocks.tsx InvoiceRows). */
export function invoiceView(i: OwnerInvoiceRow): InvoiceView {
  const s = invoiceStatus(i);
  const debit = debitLine(i.debit, day, cents);
  return { number: i.invoice_number, title: `${i.invoice_number} · ${invoiceTitle(i, monthOf)}`, meta: [i.vehicle_name, `Issued ${day(i.billing_date)}`, ...(debit ? [debit] : [])],
    amount: cents(i.total_cents), status: s.label, tone: s.badge.includes('red') ? 'red' : s.badge.includes('grey') || s.badge.includes('outline') ? 'muted' : 'dark', payable: i.payable,
    href: `/owner/invoices/${encodeURIComponent(i.invoice_number)}` };
}

/** A booking on the Coming up timeline (home and one car). */
export function comingView(b: OwnerBooking, title: string, ownTitle = false): ComingView {
  return { id: b.booking_id, date: when(b.pickup_at, false), title: ownTitle && b.booking_type === 'owner' ? 'Your booking' : title,
    amount: ownTitle && b.booking_type === 'owner' ? null : amountText(b, (c) => money(c)), now: b.status === 'on_rent',
    status: viewOf(b) === 'unavailable' ? HOME.unavailable : b.status === 'on_rent' ? HOME.onRentNow : HOME.confirmed, range: `${when(b.pickup_at)} to ${when(b.return_at)}` };
}

export const monthsView = (m: MonthStat[]): MonthView[] => m.map((x) => ({ key: x.key, label: x.label, short: x.short, current: x.current, rental_cents: x.rental_cents, days: x.days, bookings: x.bookings,
  fees_cents: x.fees_cents, held: x.held, payout_cents: x.payout_cents, statement_id: x.statement_id, cars: x.cars }));

/** The next 12 months (owner/Forecast.tsx). */
export function forecastView(f: OwnerForecast | null): ForecastView {
  const cars = (f?.cars ?? []).filter((c) => c?.months?.length);
  const all = f ? totals(f) : [];
  return {
    empty: cars.length ? null : 'The forecast starts once your car is on the program.',
    intro: 'An estimate, not a promise: projected occupancy and owner revenue before fees. Bookings hidden from you are not counted.',
    total: cars.length > 1 ? `All ${cars.length} cars, the next 12 months: about ${est(all.reduce((s, m) => s + m.revenue_cents, 0))} in owner revenue, ${pctOf(Math.round(all.reduce((s, m) => s + m.occupancy_bps, 0) / all.length))} occupancy on average.` : null,
    cars: cars.map((c) => ({ name: c.name, sum: `about ${est(c.months.reduce((s, m) => s + m.revenue_cents, 0))} over 12 months`, basis: basisLine(c),
      months: c.months.map((m) => ({ label: monthShort(m.month), pct: pctOf(m.occupancy_bps), bps: m.occupancy_bps, revenue: est(m.revenue_cents) })) }))
  };
}

/** The fleet supplier's lease (owner/FleetLeaseCard.tsx). */
export function fleetView(lease: FleetLeaseView): FleetView {
  const on = lease.cars.filter((c) => c.status === 'on_lease');
  const monthly = on.reduce((s, c) => s + (c.monthly_cents ?? 0), 0);
  return {
    summary: `${on.length ? `CarmaCars leases ${on.length} of your cars for ${money(monthly)} a month in all. ` : ''}${lease.next_payment_on ? `Next payment: ${day(lease.next_payment_on)}, for the month before. ` : ''}You pay CarmaCars no fees: no invoices, no debits.`,
    cars: lease.cars.map((c) => ({ vehicle_id: c.vehicle_id, name: c.name, plate: c.plate, tier: c.tier === 'troubled' ? 'Troubled' : c.tier === 'regular' ? 'Regular' : '-',
      monthly: c.monthly_cents !== null ? money(c.monthly_cents) : '-', since: c.delivered_on ? day(c.delivered_on) : 'Waiting for our check', next: c.next_payment_on ? day(c.next_payment_on) : '-' })),
    note: 'The tier of each car is set when you add it and does not change. Part months are paid by the day. The ServiceOntario forms each car needs (the lease to CarmaCars, and the transfer into your corporation when it is not registered to it yet) are filled in for you: Documents.'
  };
}
