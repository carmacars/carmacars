// REQ-1403: what the assistant reads to answer a question, and how the answer looks. Each read is one the person's own screens use, or
// app.assistant_look (7762), so the database decides what they may see. Every read gives its cards and the facts in words: the
// model words its answer from the facts, and a number that is not in them is never shown (agent.ts, grounded). Pure.
import { addDays, shortDate as dayWord, torontoParts, minutesToClock, longDate, validIso } from '../../lib/dates.ts';
import type { Portal, ToolName } from './tools.ts';
import type { Deps, Out, Row } from './agent.ts';

type R = Record<string, unknown>;
export interface Read { out: Out[]; /** more than the cards show, for the model only */ facts?: string }

const money = (c: unknown) => (c === null || c === undefined ? '' : `$${(Number(c) / 100).toLocaleString('en-CA', { minimumFractionDigits: Number(c) % 100 ? 2 : 0, maximumFractionDigits: 2 })}`);
/** An instant as staff say it: "Sat, Dec 26, 10:00 a.m." in Toronto. */
export function at(iso: unknown): string {
  if (typeof iso !== 'string' || !iso) return '';
  if (iso.length === 10 && validIso(iso)) return dayWord(iso);
  const p = torontoParts(iso);
  return `${dayWord(p.date)}, ${minutesToClock(p.minutes)}`;
}
const time = (iso: unknown) => minutesToClock(torontoParts(String(iso)).minutes);
const plain = (s: unknown) => String(s ?? '').replace(/_/g, ' ');
const join = (...x: unknown[]) => x.filter(Boolean).join(' · ');
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const arr = (x: unknown): R[] => (Array.isArray(x) ? (x as R[]) : []);
const obj = (x: unknown): R => (x && typeof x === 'object' && !Array.isArray(x) ? (x as R) : {});
const bookingHref = (p: Portal, n: unknown) => (p === 'field' ? undefined : p === 'admin' ? `/admin/bookings/${String(n)}` : `/staff/bookings/${String(n)}`);
const carHref = (p: Portal, id: unknown) => (p === 'field' || !id ? undefined : `/${p === 'admin' ? 'admin' : 'staff'}/vehicles/${String(id)}`);

const NEEDS: Record<string, string> = { car_out: 'the car is still out', service: 'service due', signature: 'not signed', id: 'ID not verified', deposit: 'no deposit', nobody: 'nobody assigned' };
const needsWords = (n: unknown) => (Array.isArray(n) && n.length ? n.map((x) => NEEDS[String(x)] ?? plain(x)).join(', ') : '');
/** "today", "tomorrow", "Sat, Dec 26" or "Sat, Dec 26 to Sun, Dec 27". */
export function span(from: string, to: string, today: string): string {
  const one = (d: string) => (d === today ? 'today' : d === addDays(today, 1) ? `tomorrow (${dayWord(d)})` : dayWord(d));
  return from === to ? one(from) : `${dayWord(from)} to ${dayWord(to)}`;
}

/** The words that must all be in a car's name, colour, class or plate: "black SUVs" finds a black SUV, "the white truck" a white pickup. */
export function carWords(q: string): string[] {
  const same: Record<string, string> = { suvs: 'suv', trucks: 'pickup', truck: 'pickup', vans: 'van', minivan: 'van', minivans: 'van', sedans: 'sedan', convertibles: 'convertible', benz: 'mercedes', merc: 'mercedes', chevy: 'chevrolet', vw: 'volkswagen', gray: 'grey' };
  return q.toLowerCase().replace(/[^a-z0-9 -]/g, ' ').split(/\s+/).filter((w) => w && !['the', 'a', 'an', 'car', 'cars', 'vehicle', 'our', 'any', 'or', 'and', 'one', 'with', 'in'].includes(w)).map((w) => same[w] ?? w);
}
export const carFits = (c: R, colour: string | undefined, q: string) => {
  const hay = [c.name, c.class, c.body_type, c.plate, c.car_code, colour].filter(Boolean).join(' ').toLowerCase().replace(/gray/g, 'grey');
  const w = carWords(q);
  return w.length > 0 && w.every((x) => hay.includes(x));
};

/** The tools answered here (tools.ts lists who may use each); null: agent.ts reads the others. */
export async function look(d: Deps, tool: ToolName, a: R): Promise<Read | null> {
  const p = d.who.portal;
  if (!d.look || !d.ops) return null;
  switch (tool) {
    case 'schedule': {
      const from = String(a.from), to = String(a.to ?? a.from), side = String(a.side ?? 'both');
      const v = await d.look('schedule', { from, to });
      const rows = arr(v.rows).filter((r) => side === 'both' || r.side === side);
      const days = from !== to;
      const nP = Number(v.pickups ?? 0), nR = Number(v.returns ?? 0);
      const what = side === 'pickup' ? many(nP, 'pickup') : side === 'return' ? many(nR, 'return') : `${many(nP, 'pickup')} and ${many(nR, 'return')}`;
      const line = (r: R): Row => ({ title: `${days ? at(r.at) : time(r.at)}: ${side === 'both' ? `${String(r.side)}, ` : ''}${String(r.renter || 'no name')}, ${String(r.car)}`,
        sub: join(r.booking_number, r.plate, r.how, r.done ? 'done' : r.late ? 'late' : r.status === 'pending_payment' ? 'waiting to sign and pay' : needsWords(r.needs) && `still needs: ${needsWords(r.needs)}`, r.staff && `with ${String(r.staff)}`),
        href: bookingHref(p, r.booking_number) });
      return { out: [{ type: 'results', title: `${what} ${span(from, to, d.today)}`, rows: rows.slice(0, 30).map(line), empty: v.near ? 'None that you see: cars out, going out in the next 3 days, and your own.' : 'None in the calendar.' }],
        facts: join(rows.length > 30 && 'Only the first 30 are listed.', v.near && 'Only cars out, going out in the next 3 days, and their own customers or jobs are counted.') || undefined };
    }
    case 'cars_now': {
      const v = await d.ops('bookings_now', {});
      const s = obj(v.summary), show = String(a.show);
      if (show === 'free' || show === 'shop') {
        const not = ((await d.look('colours', {}).catch(() => ({}))) as { not_ours?: string[] }).not_ours ?? [];
        const rows = arr(v.cars).filter((c) => !not.includes(String(c.id)) && (show === 'free' ? c.state === 'free' : c.state !== 'free'));
        return { out: [{ type: 'results', title: show === 'free' ? `${many(rows.length, 'car')} available now` : `${many(rows.length, 'car')} in the shop or being cleaned`, empty: show === 'free' ? 'No car is available now.' : 'None.',
          rows: rows.slice(0, 40).map((c) => ({ title: String(c.name), sub: join(c.plate, c.colour, show === 'shop' && plain(c.why), c.until && `until ${at(c.until)}`, obj(c.next).pickup_at && `next pickup ${at(obj(c.next).pickup_at)}`, show === 'free' && Number(c.idle_days) > 0 && `parked ${many(Number(c.idle_days), 'day')}`), href: carHref(p, c.id) })) }] };
      }
      const out = arr(v.out).filter((b) => show !== 'overdue' || b.due === 'overdue');
      const late = (m: unknown) => { const n = Number(m); return n >= 2880 ? many(Math.floor(n / 1440), 'day') : n >= 120 ? many(Math.floor(n / 60), 'hour') : many(n, 'minute'); };
      return { out: [{ type: 'results', title: show === 'overdue' ? (out.length ? `${many(out.length, 'car')} overdue` : 'No car is overdue') : `${many(out.length, 'car')} out now`,
        empty: show === 'overdue' ? 'Every car that is due back is back.' : 'No car is out.',
        rows: out.slice(0, 40).map((b) => ({ title: `${String(obj(b.renter).name ?? 'No name')}: ${String(obj(b.car).name)}`,
          sub: join(b.number, obj(b.car).plate, b.due === 'overdue' ? `${late(b.minutes_late)} late, was due ${at(b.return_at)}` : `back ${at(b.return_at)}`, b.unrecorded && 'check-in not recorded'), href: bookingHref(p, b.number) })) }],
        facts: `${many(Number(s.out ?? 0), 'car')} out, ${Number(s.overdue ?? 0)} overdue, ${Number(s.due_today ?? 0)} due back today, ${Number(s.free ?? 0)} available, ${Number(s.maintenance ?? 0)} in the shop.` };
    }
    case 'booking': {
      const v = await d.look('booking', { q: a.booking });
      if (!v.found) return { out: [{ type: 'text', text: `No booking has the number ${String(a.booking)}.` }] };
      const m = obj(v.money), pay = obj(m.pay), late = Number(m.later_open_cents ?? 0);
      const open = Number(pay.open_cents ?? 0) + late;
      const ext = obj(v.extension);
      const rows: Row[] = [
        { title: `${String(v.renter ?? 'No name')}: ${String(v.car)}`, sub: join(v.plate, v.phone, v.email), href: bookingHref(p, v.booking_number) },
        { title: `${at(v.pickup_at)} to ${at(v.return_at)}`, sub: join(v.days && many(Number(v.days), 'day'), v.pickup_place && `pickup: ${String(v.pickup_place)}`, v.return_place && v.return_place !== v.pickup_place && `return: ${String(v.return_place)}`, v.late && 'late') },
        ...(v.signed === undefined ? [] : [{ title: v.needs ? (needsWords(v.needs) ? `Before pickup: ${needsWords(v.needs)}` : 'Ready for pickup') : 'Papers', sub: join(v.signed ? 'signed' : 'not signed', v.id_verified ? 'ID verified' : 'ID not verified', v.deposit_ok !== undefined && (v.deposit_ok ? 'deposit in or not needed' : 'no deposit yet')) }]),
        ...(m.total_cents === undefined ? [] : [{ title: open > 0 ? `${money(open)} still to pay` : 'Nothing to pay', sub: join(`rental ${money(m.total_cents)} with tax`, `paid ${money(pay.paid_cents ?? 0)}`, late > 0 && `later charges ${money(late)}`, m.deposit_waived ? 'deposit waived' : `deposit ${money(m.deposit_cents)}`) }]),
        ...(ext.status ? [{ title: `Extension ${plain(ext.status)}`, sub: `to ${at(ext.to)}` }] : []),
        ...arr(v.staff).map((j) => ({ title: `${plain(j.kind).replace(/^./, (c) => c.toUpperCase())}: ${String(j.who ?? 'nobody assigned')}`, sub: join(at(j.at), plain(j.status)) }))];
      const no = String(v.booking_number);
      const said = a.about === 'signed' && v.signed !== undefined ? (v.signed ? `Yes, the agreement of ${no} is signed.` : `No, the agreement of ${no} is not signed.`)
        : a.about === 'id' && v.id_verified !== undefined ? (v.id_verified ? `Yes, every driver on ${no} has a verified ID.` : `No, a driver on ${no} has no verified ID yet.`)
          : a.about === 'paid' && m.total_cents !== undefined && ['pending_payment', 'confirmed', 'on_rent', 'returned', 'closed'].includes(String(v.status))
            ? `${open > 0 ? `No, ${money(open)} is still to pay on ${no}` : v.bill_to === 'insurer' ? `The renter of ${no} has nothing to pay. The insurer is billed: see its invoice` : `Yes, the rental of ${no} is paid`}.${v.deposit_ok === false ? ' The deposit is not in yet.' : ''}` : '';
      return { out: [...(said ? [{ type: 'text' as const, text: said }] : []), { type: 'results', title: `${no}: ${plain(v.status)}`, rows }],
        facts: join(v.handed_over_at && `handed over ${at(v.handed_over_at)}`, v.checked_in_at && `returned ${at(v.checked_in_at)}`, m.daily_cents && `${money(m.daily_cents)} a day before tax`, obj(pay.next).due_at && `next payment ${money(obj(pay.next).cents)} due ${at(obj(pay.next).due_at)}`, v.bill_to === 'insurer' && 'billed to the insurer') };
    }
    case 'car': {
      const rows = arr((await d.look('car', { q: a.car })).rows);
      const one = (c: R): Row[] => {
        const r = obj(c.rates), now = obj(c.now), next = obj(c.next), b = obj(c.blocked);
        return [{ title: String(c.car), sub: join(c.plate, c.colour, c.car_code, plain(c.status), c.odometer_km && `${Number(c.odometer_km).toLocaleString('en-CA')} km`, c.listing && `listing ${plain(c.listing)}`, c.on_policy === undefined ? '' : c.on_policy ? 'on the fleet policy' : 'not on the fleet policy'), href: carHref(p, c.id) },
          { title: now.booking_number ? `${String(now.renter)} has it, back ${at(now.back)}${now.late ? ' (late)' : ''}${now.unrecorded ? ', check-in not recorded' : ''}` : b.reason ? `Blocked: ${plain(b.reason)}${b.until ? ` until ${at(b.until)}` : ''}` : 'Nobody has it now', sub: join(now.booking_number, next.booking_number && `next: ${String(next.booking_number)}, ${at(next.pickup_at)} to ${at(next.return_at)}`) },
          ...(r.daily ? [{ title: `${money(r.daily)} a day`, sub: join(r.weekly && `${money(r.weekly)} a week`, r.monthly && `${money(r.monthly)} a month`, r.deposit && `deposit ${money(r.deposit)}`, r.km && `${String(r.km)} km a day`) }] : []),
          ...(arr(c.expiries).length ? [{ title: 'Expiry dates', sub: arr(c.expiries).map((e) => `${String(e.label)}: ${at(e.on)}`).join(' · ') }] : [])];
      };
      if (!rows.length) return { out: [{ type: 'text', text: `No car matches "${String(a.car)}". Try the plate, the car code or the model.` }] };
      return { out: rows.slice(0, 4).map((c) => ({ type: 'results' as const, title: String(c.car), rows: one(c).map((x, i) => (i ? x : { ...x, title: 'The car' })) })), facts: rows.length > 4 ? `${rows.length - 4} more match.` : undefined };
    }
    case 'tasks': {
      const v = await d.look('tasks', { q: a.q ?? '' });
      const n = Number(v.count ?? 0);
      return { out: [{ type: 'results', title: `${many(n, 'open task')}${a.q ? ` with "${String(a.q)}"` : ''}`, empty: 'No open task.',
        rows: arr(v.rows).map((r) => ({ title: String(r.title), sub: join(r.booking_number, r.due_at && `due ${at(r.due_at)}`, r.priority !== 'normal' && plain(r.priority), p === 'admin' && plain(r.queue), r.mine && 'yours') })) }] };
    }
    case 'who_owes': {
      const rows = arr((await d.ops('overdue_payments', {})).rows).map((r): R => ({ ...r, c: Number(r.due_cents ?? 0) })).filter((r) => Number(r.c) > 0);
      const total = rows.reduce((n, r) => n + Number(r.c), 0);
      return { out: [{ type: 'results', title: rows.length ? `${many(rows.length, 'booking')} with money overdue: ${money(total)}` : 'Nobody is overdue on a payment', empty: 'Every payment that is due is in.',
        rows: rows.slice(0, 40).map((r) => ({ title: `${String(obj(r.renter).name ?? 'No name')}: ${money(r.c)}`, sub: join(r.number, plain(r.status), obj(r.car).name, Number(r.later_cents) > 0 && `later charges ${money(r.later_cents)}`, obj(obj(r.pay).next).due_at && obj(r.pay).state === 'overdue' && `due since ${at(obj(obj(r.pay).next).due_at)}`), href: bookingHref(p, r.number) && `${bookingHref(p, r.number)}?tab=money` })) }] };
    }
    case 'leads': {
      const v = await d.ops('sales_leads', { status: 'open', sort: 'newest', limit: 20, ...(a.days ? { age: Number(a.days) } : {}) });
      const n = Number(v.count ?? 0), href = p === 'admin' ? '/admin/leads' : '/staff/leads';
      return { out: [{ type: 'results', title: `${many(n, 'open lead')}${a.days ? ` from the last ${Number(a.days) === 1 ? '24 hours' : `${String(a.days)} days`}` : ''}`, empty: 'No open lead.',
        rows: arr(v.rows).map((l) => ({ title: String(l.name || 'No name'), sub: join(at(l.created_at), l.source, l.vehicle, l.assigned_name ? `with ${String(l.assigned_name)}` : 'nobody has it', l.first_contact_at ? 'contacted' : 'not contacted yet'), href })) }] };
    }
    case 'waiting': {
      const rows = arr((await d.ops('unanswered', {})).rows);
      const wait = (m: unknown) => { const n = Number(m); return n >= 120 ? many(Math.floor(n / 60), 'hour') : many(n, 'minute'); };
      const base = p === 'admin' ? '/admin/messages' : '/staff/messages';
      return { out: [{ type: 'results', title: rows.length ? `${many(rows.length, 'person', 'people')} waiting for a reply` : 'Nobody is waiting for a reply', empty: 'Every call and message is answered.',
        rows: rows.slice(0, 20).map((r) => ({ title: `${String(r.name)}: ${plain(r.kind)}`, sub: join(`${wait(r.minutes)} ago`, r.booking_number, String(r.preview ?? '').slice(0, 90)), href: base })) }] };
    }
    case 'team': {
      const day = String(a.day ?? d.today), v = await d.look('team', { day });
      const rows = arr(v.rows), now = arr(v.now);
      const role: Record<string, string> = { cs: 'Customer service', fleet: 'Fleet', finance: 'Finance', sales: 'Sales', growth: 'Growth', field: 'Field' };
      return { out: [...(day === d.today ? [{ type: 'results' as const, title: now.length ? `${many(now.length, 'person', 'people')} working now` : 'Nobody is clocked in now', rows: now.map((x) => ({ title: String(x.name), sub: join(x.role, `since ${time(x.since)}`) })), empty: '' }] : []),
        { type: 'results', title: `Shifts ${span(day, day, d.today)}`, rows: rows.map((x) => ({ title: String(x.name), sub: join(role[String(x.role)] ?? x.role, `${time(x.from)} to ${time(x.to)}`) })), empty: 'No shift is planned.' }] };
    }
    case 'month_money': {
      const month = String(a.month ?? d.today.slice(0, 7));
      const v = await d.ops('finance_dashboard', { month: `${month}-01` });
      const m = arr(v.pnl).find((x) => String(x.month).startsWith(month)) ?? {};
      const name = longDate(`${month}-01`).split(' ').slice(1).filter((_, i) => i !== 1).join(' ');
      return { out: [{ type: 'results', title: `${name}: ${money(m.in_cents ?? 0)} received`, rows: [
        { title: `Paid to owners ${money(m.payouts_cents ?? 0)}`, sub: join(`refunds ${money(m.refunds_cents ?? 0)}`, `expenses ${money(m.expenses_cents ?? 0)}`, `commissions ${money(m.commissions_cents ?? 0)}`) },
        { title: `Left after all that: ${money(m.net_cents ?? 0)}`, sub: 'Money in and out as recorded, not the accountant\'s figures', href: p === 'admin' ? '/admin/finance' : '/staff/finance' }] }] };
    }
    case 'my_shifts': {
      const v = await d.ops('my_shifts', {});
      const row = (s: R): Row => ({ title: at(s.starts_at), sub: join(`to ${time(s.ends_at)}`, s.note), href: '/staff/field/shifts' });
      const open = arr(v.open).filter((o) => !o.mine && Number(o.taken ?? 0) < Number(o.capacity ?? 1));
      return { out: [{ type: 'results', title: many(arr(v.mine).length, 'shift') + ' booked', rows: arr(v.mine).map(row), empty: 'You have no shift booked.' },
        ...(open.length ? [{ type: 'results' as const, title: `${many(open.length, 'shift')} you can take`, rows: open.slice(0, 8).map(row) }] : [])] };
    }
    case 'how_to': {
      // the guide files a longer rental under "Edit a booking": "extend a rental" alone found the weekly rentals part (live check, Dec 26)
      const q = String(a.question);
      const rows = arr((await d.look('guide', { q: /\bextend/i.test(q) ? `${q} edit booking` : q })).rows);
      const guide = p === 'admin' ? '/admin/guide' : p === 'va' ? '/staff/guide' : '/staff/field/guide';
      const rule = d.policy ? await d.policy(String(a.question)).catch(() => null) : null;
      if (!rows.length && !rule) return { out: [{ type: 'results', title: 'Nothing in the guide on that', rows: [], empty: 'Try other words, or report it with the bug button so we can add it.' }] };
      return { out: rows.length ? [{ type: 'results', title: 'From the guide', rows: rows.slice(0, 3).map((g) => ({ title: String(g.title), sub: String(g.chapter), href: `${guide}#${String(g.slug)}` })) }] : [],
        facts: [...rows.map((g) => `Guide, ${String(g.chapter)}, ${String(g.title)}: ${String(g.text)}`), ...(rule ? [`What we tell renters: ${rule}`] : [])].join('\n\n') };
    }
    case 'policy': {
      const rule = d.policy ? await d.policy(String(a.question)) : null;
      if (rule) return { out: [{ type: 'text', text: `What we tell renters: ${rule}` }] };
      return look(d, 'how_to', a);
    }
    case 'open_questions': {
      const v = await d.look('questions', {});
      return { out: [{ type: 'results', title: `${String(v.answered)} of ${String(v.asked)} questions answered in 30 days`, empty: 'Every question had an answer.',
        rows: arr(v.rows).map((x) => ({ title: String(x.question).slice(0, 160), sub: join(at(x.at), x.portal === 'va' ? x.fn : x.portal) })) }] };
    }
    default: return null;
  }
}

/** A guide's steps as plain words, for when the model cannot word them: no markdown marks, the first lines. */
export function stepsOf(md: string, max = 700): string {
  const t = md.replace(/^#+\s*/gm, '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/^>\s*/gm, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\n{2,}/g, '\n').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return cut.slice(0, Math.max(cut.lastIndexOf('\n'), cut.lastIndexOf('. ') + 1, 200)).trim();
}
