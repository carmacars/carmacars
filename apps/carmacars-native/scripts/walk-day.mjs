#!/usr/bin/env node
// A busy day in the local database, for the walkthrough films: without it every staff list is empty, since the sample bookings
// all start next week. Moves the first booking of each sample car to around today, for made-up renters, with payments, leads,
// chats and messages. Local database only (local-people.mjs refuses any other). Run again: it changes nothing.
import { sql } from './local-people.mjs';

const PEOPLE = ['Amara Osei', 'Liam Tremblay', 'Priya Nair', 'Noah Kowalski', 'Sofia Mendes', 'Omar Haddad', 'Chloe Martin', 'Daniel Park', 'Fatima Noor', 'Lucas Silva', 'Hannah Weiss', 'Kwame Boateng', 'Mei Lin', 'Jonas Berg'];
// per car, in order: the state, pickup in days from today; the first and fifth stay with the sample renter
const LONG = (b) => Math.round((b.return_at - b.pickup_at) / 86400000); // a trip's days
const DAY = [['on_rent', -1], ['on_rent', 'back today'], ['on_rent', 'late'], ['on_rent', -1], ['closed', -20], ['on_rent', -2], ['confirmed', 0], ['confirmed', 0], ['confirmed', 0], ['requested', 3],
  ['requested', 2], ['requested', 5], ['offered', 4], ['offered', 2], ['closed', -12], ['closed', -9], ['returned', -5], ['closed', -15], ['confirmed', 1], ['confirmed', 2]];
await sql.begin(async (tx) => {
  if ((await tx`select 1 from leads where source_url = '/walk-day'`).length) return;
  // the migrations carry owners of the real fleet: in a film they are made-up people too
  await tx`set local session_replication_role = replica`; // the states are written as they are: no email, no task, no charge
  await tx`update owners o set legal_name = 'Partner owner ' || x.n, email = 'partner' || x.n || '@example.test', phone = '+1416555' || lpad((200 + x.n)::text, 4, '0')
    from (select id, row_number() over (order by created_at, id) as n from owners where email is distinct from 'sample.owner@example.test') x where x.id = o.id`;
  await tx`update partners p set business_name = 'Partner fleet ' || x.n from (select id, row_number() over (order by created_at, id) as n from partners) x where x.id = p.id`;
  await tx`update channel_partners c set name = 'Partner fleet ' || (x.n + 10) from (select id, row_number() over (order by created_at, id) as n from channel_partners) x where x.id = c.id`;
  await tx`update channel_partners c set name = p.business_name from partners p where p.id = c.partner_id`;
  const renters = [];
  for (const [i, name] of PEOPLE.entries()) {
    const [r] = await tx`insert into renters (legal_name, date_of_birth, mobile, email, identity_status, city, province)
      values (${name}, ${`19${80 + i}-04-1${i % 9}`}, ${`+1416555${String(110 + i).padStart(4, '0')}`}, ${`${name.toLowerCase().replace(' ', '.')}@example.test`}, ${i % 4 ? 'verified' : 'pending'}, 'Toronto', 'ON') returning id`;
    renters.push(r.id);
  }
  const all = await tx`select id, vehicle_id, renter_id, pickup_at, return_at from bookings order by booking_number`;
  const cars = [...new Set(all.map((b) => b.vehicle_id))];
  for (const [i, car] of cars.entries()) {
    const own = all.filter((b) => b.vehicle_id === car); const first = own[0]; const [state, at] = DAY[i % DAY.length]; const days = at === 'back today' ? -LONG(first) : at === 'late' ? -LONG(first) - 1 : at;
    const mine = i === 0 || i === 4;
    for (const [j, b] of own.entries()) if (!(mine && j === 0) && !(i === 1 && j === 1)) await tx`update bookings set renter_id = ${renters[(i * 3 + j) % renters.length]} where id = ${b.id}`;
    // whole days only: the price and the day count stay right
    const [b] = await tx`with d as (select ((now() at time zone 'America/Toronto')::date + ${days}::int) - (pickup_at at time zone 'America/Toronto')::date as n from bookings where id = ${first.id})
      update bookings b set status = ${state}, pickup_at = pickup_at + make_interval(days => d.n), return_at = return_at + make_interval(days => d.n), original_return_at = original_return_at + make_interval(days => d.n),
        booked_at = now() - make_interval(days => ${Math.max(1, 2 - days)}::int), created_at = now() - make_interval(days => ${Math.max(1, 2 - days)}::int),
        requested_at = now() - make_interval(mins => ${20 + i * 7}::int), offer_expires_at = case when ${state} = 'offered' then now() + interval '20 hours' end
      from d where b.id = ${first.id} returning b.id, b.renter_id, b.pickup_at, b.return_at, b.total_due_at_booking_cents as due`;
    const out = ['on_rent', 'returned', 'closed'].includes(state);
    if (out) await tx`update bookings set handed_over_at = pickup_at, confirmed_at = booked_at, odometer_out_km = ${18000 + i * 911}, fuel_out_pct = 100 where id = ${b.id}`;
    if (['returned', 'closed'].includes(state)) await tx`update bookings set checked_in_at = return_at, end_reason = 'normal', odometer_in_km = ${18400 + i * 911}, fuel_in_pct = 100 where id = ${b.id}`;
    if (state === 'on_rent') await tx`update vehicles set status = 'on_rent' where id = ${car}`;
    if (!['requested', 'offered'].includes(state)) await tx`insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at, created_at)
      values (${b.id}, ${b.renter_id}, 'booking_total', 'charge', ${i % 3 ? 'e_transfer' : 'card'}, ${b.due}, 'succeeded', now() - make_interval(hours => ${1 + i * 5}::int), now() - make_interval(hours => ${1 + i * 5}::int))`;
    await tx`insert into messages (direction, channel, body, renter_id, booking_id, status, occurred_at) values ('inbound', 'portal', ${['Can I pick the car up a little earlier?', 'Thank you, see you at 10.', 'Is there a phone cable in the car?', 'Can I add my partner as a driver?'][i % 4]}, ${b.renter_id}, ${b.id}, 'received', now() - make_interval(mins => ${12 + i * 41}::int))`;
  }
  for (const [i, [kind, text]] of [['contact', 'Do you have a seven seat car for next weekend?'], ['owner_program', 'I would like to list my 2023 sedan.'], ['chauffeur', 'A car with a driver for a wedding in June.'], ['phone', 'Asked about monthly prices.'], ['contact', 'Can I return the car at the airport?'], ['owner_program', 'How much could my SUV earn?']].entries())
    await tx`insert into leads (kind, name, email, phone, message, source_url, created_at) values (${kind}, ${PEOPLE[(i * 2 + 3) % PEOPLE.length]}, ${`lead${i}@example.test`}, ${`+1647555${String(120 + i).padStart(4, '0')}`}, ${text}, '/walk-day', now() - make_interval(mins => ${9 + i * 55}::int))`;
  for (const [i, text] of ['Hi, is the white sedan free this Friday?', 'What do I need to bring at pickup?'].entries()) {
    const [c] = await tx`insert into chat_conversations (name, email, status, started_by, human_requested_at, page, last_message_at, last_visitor_at) values (${PEOPLE[i + 6]}, ${`chat${i}@example.test`}, 'waiting', 'visitor', now(), '/cars', now(), now()) returning id`;
    await tx`insert into chat_messages (conversation_id, sender, body) values (${c.id}, 'visitor', ${text})`;
  }
});
await sql.end();
