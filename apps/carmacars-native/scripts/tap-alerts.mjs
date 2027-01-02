// REQ-1529: what the alerts of sim-taps.mjs are about: for each person the page an alert names, and what only that page shows.
// Local seeded people only. record-answers.mjs --alerts keeps the site's answers for these pages.
import { account, sql } from './local-people.mjs';
import { targetFor } from '../src/logic/links.ts';

export async function tapAlerts() {
  const mail = {}; for (const who of ['admin', 'field', 'renter', 'owner']) mail[who] = await account(who);
  const idOf = async (who) => (await sql`select id from users where email = ${mail[who]}`)[0].id;
  const [b] = await sql`select b.id, b.booking_number as n, b.renter_id, b.vehicle_id from bookings b join renters r on r.id = b.renter_id where r.user_id = ${await idOf('renter')} order by b.booking_number desc limit 1`;
  const [job] = await sql`insert into field_jobs (kind, booking_id, vehicle_id, assigned_to, scheduled_at) values ('other', ${b.id}, ${b.vehicle_id}, ${await idOf('field')}, now() + interval '3 hours') returning id`;
  await sql`insert into messages (direction, channel, body, renter_id, booking_id, status) values ('inbound', 'sms', 'Is there a phone holder in the car?', ${b.renter_id}, ${b.id}, 'received')`;
  const [car] = await sql`select v.id, v.model from vehicles v join owners o on o.id = v.owner_id where o.user_id = ${await idOf('owner')} order by v.created_at, v.id limit 1`;
  const alerts = {
    admin: [{ url: `/admin/bookings/${b.n}`, has: b.n }, { url: `/admin/messages?c=r:${b.renter_id}`, id: 'msg-log' }],
    field: [{ url: `/staff/field/jobs/${job.id}`, has: b.n }],
    renter: [{ url: `/account/bookings/${b.n}`, has: b.n }],
    owner: [{ url: `/owner/vehicles/${car.id}`, has: car.model }]
  };
  return Object.entries(alerts).map(([who, list]) => ({ who, email: mail[who], alerts: list.map((a) => ({ ...a, screen: targetFor(a.url).href })) }));
}
