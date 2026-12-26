import { notFound } from 'next/navigation';
import { door } from '@/server/door';
import { bookingPics } from '@/server/car-pics';
import { InsuranceList, type InsBase, type InsList } from './InsuranceList';
import { InsuranceRental, type InsRental } from './InsuranceRental';
import { NewInsuranceRental, type InsDraft, type InsF } from './NewInsuranceRental';
// Not listed (the form's choice for a typed insurer; a client module's constant is not readable here)
const INS_NEW = '__new__';
import { torontoInputOf } from '@/lib/dates';
import { DraftGone } from './DraftGone';
import { CLAIM_STATUS, RENTAL_TABS } from './model';

// The three pages of Insurance replacements (5120), shared by Admin and the staff portal (Finance, customer service): each
// route checks its portal first, then reads through the staff door, which checks the person again.
type Who = { userId: string; aal?: 'aal1' | 'aal2' | null };
const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined);

export async function ListPage({ who, base, sp }: { who: Who; base: InsBase; sp: Record<string, string | string[] | undefined> }) {
  const s = { q: one(sp.q), stage: one(sp.stage), aging: /^\d{1,3}$/.test(one(sp.aging) ?? '') ? one(sp.aging) : undefined, insurer: one(sp.insurer), claim_status: one(sp.claim_status) && Object.hasOwn(CLAIM_STATUS, one(sp.claim_status)!) ? one(sp.claim_status) : undefined };
  const data = await door<InsList>(who.userId, 'ops_read', 'insurer_rentals', s, who.aal);
  return <InsuranceList data={data} base={base} sp={s} pics={await bookingPics(data.rows.map((r) => r.booking_number))} />;
}

export async function RentalPage({ who, base, number, added, tab }: { who: Who; base: InsBase; number: string; added: boolean; tab?: string }) {
  if (!/^[A-Za-z]{2,4}-\d{3,8}$/.test(number)) notFound();
  const x = await door<InsRental>(who.userId, 'ops_read', 'insurer_rental', { booking: number }, who.aal).catch((e: unknown) => {
    if (e instanceof Error && /not billed to an insurer|booking: the booking number/.test(e.message)) return null;
    throw e;
  });
  if (!x) notFound();
  // the one-PDF link only when its file exists: the invoice and a Blind Spot agreement on the latest version (the route answers 404 otherwise)
  // REQ-1206: the cars of the fleet, for Change the car driven (empty when the person may not list them)
  const [st, cars] = await Promise.all([
    x.invoice ? door<{ versions?: Array<{ version_no: number; blindspot: string | null }> }>(who.userId, 'ops_read', 'agreement_state', { booking: x.booking.id }, who.aal).catch(() => null) : Promise.resolve(null),
    door<Car[]>(who.userId, 'ops_read', 'manual_rental_vehicles', {}, who.aal).catch(() => [] as Car[])]);
  const latest = [...(st?.versions ?? [])].sort((a, b) => b.version_no - a.version_no)[0];
  return <InsuranceRental x={x} base={base} added={added} packReady={!!latest?.blindspot} cars={cars} tab={RENTAL_TABS.find((k) => k === tab) ?? 'rental'} />;
}

type Car = { id: string; name: string; plate: string | null; retired: boolean };
type DraftGet = { id: string; data: InsDraft['data']; status: string; booking_number: string | null; closed_by: string | null; finished_at: string | null } | null;
/** REQ-994 (6464): what Add fills in from a request or an offer being switched to an insurance replacement */
type SwitchSource = { booking_number: string; status: string; renter_name: string | null; renter_email: string | null; renter_phone: string | null;
  vehicle_id: string | null; pickup_at: string; return_at: string; insurer_id: string | null; claim_number: string | null;
  adjuster_name: string | null; adjuster_email: string | null; adjuster_phone: string | null;
  /** REQ-1171 (7264): what the renter typed when they asked for an insurance replacement */ insurer_typed?: string | null; at_fault?: string | null };
const seedOf = (s: SwitchSource): InsF => Object.fromEntries(Object.entries({
  from_booking: s.booking_number, renter_name: s.renter_name, renter_email: s.renter_email, renter_phone: s.renter_phone,
  car_mode: 'fleet', vehicle_id: s.vehicle_id, pickup_at: torontoInputOf(s.pickup_at), return_at: torontoInputOf(s.return_at),
  insurer_id: s.insurer_id ?? (s.insurer_typed ? INS_NEW : null), insurer_name: s.insurer_id ? null : s.insurer_typed, at_fault: s.at_fault, claim_number: s.claim_number, adjuster_name: s.adjuster_name, adjuster_email: s.adjuster_email, adjuster_phone: s.adjuster_phone,
}).filter(([, v]) => v)) as InsF;

export async function NewPage({ who, base, draftId, from }: { who: Who; base: InsBase; draftId: string | undefined; from?: string }) {
  const uuid = draftId && /^[0-9a-f-]{36}$/i.test(draftId) ? draftId : null;
  const number = !uuid && from && /^[A-Za-z]{2,4}-\d{3,8}$/.test(from) ? from : null;
  const [cars, list, draft, src] = await Promise.all([door<Car[]>(who.userId, 'ops_read', 'manual_rental_vehicles', {}, who.aal),
    door<InsList & { insurers: Array<{ id: string; name: string }> }>(who.userId, 'ops_read', 'insurer_rentals', { limit: 1 }, who.aal),
    uuid ? door<DraftGet>(who.userId, 'ops_read', 'draft_get', { id: uuid }, who.aal) : Promise.resolve(null),
    // the booking being switched: refused (paid, closed, not found) shows why, and the form stays empty
    number ? door<SwitchSource>(who.userId, 'ops_read', 'insurer_switch_source', { booking: number }, who.aal).then((x) => ({ ok: true as const, x }), (e: unknown) => ({ ok: false as const, message: e instanceof Error ? e.message : String(e) })) : Promise.resolve(null)]);
  const open = draft && draft.status === 'open' ? { id: draft.id, data: draft.data } : null;
  const seed = src?.ok ? seedOf(src.x) : null;
  return (<>
    <h1 className="d3">{src?.ok ? `Switch ${src.x.booking_number} to an insurance replacement` : 'Add an insurance replacement'}</h1>
    <p className="small muted">Only the renter&apos;s name, the insurer and claim, and the dates are needed. Everything else can follow, and the invoice is made on the rental&apos;s page.</p>
    {src && !src.ok ? <p className="alert alert--error" role="alert" data-testid="ins-switch-refused"><span>{src.message}</span></p> : null}
    {uuid && !open ? <DraftGone draft={draft} base={base} /> : null}
    <NewInsuranceRental key={open?.id ?? (seed ? `from-${number}` : 'new')} cars={cars} insurers={list.insurers} base={base} draft={open} seed={seed} />
  </>);
}
