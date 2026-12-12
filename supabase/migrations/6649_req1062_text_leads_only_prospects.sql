-- 6649 (REQ-1062 fix, Dec 12): the first run of 6630 made 8 leads, 5 or more of them not prospects (a renter at pickup, owner-side
-- texts, "Yeah", "Including the ship"). A text becomes a lead only when it is a cold question: not from a number tied to a booking
-- live or ended in the last 21 days, an owner, partner, staff or driver; not a short acknowledgement (under 15 characters or 3 words);
-- not in a conversation staff already had in the 14 days before it (a staff text or a call out).
-- SCHEMA_MARKER 6649. No applied migration is edited: the function of 6630 is replaced.
set local check_function_bodies = off;

create or replace function app.sales_leads_sync(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  n integer := app.sales_leads_sync_pre6630(p_now);
  r record;
  v_lead uuid;
begin
  for r in
    select distinct on (a.thread_id) a.id, a.started_at, a.body, t.id thread_id, t.number, t.name, t.renter_id
      from phone_activity a join phone_threads t on t.id = a.thread_id
     where a.kind = 'text' and a.direction = 'in' and a.lead_id is null and nullif(btrim(coalesce(a.body, '')), '') is not null
       and a.started_at > p_now - interval '7 days' and a.started_at <= p_now - interval '15 minutes'
       and t.staff_user_id is null and t.owner_id is null and t.match_kind in ('unknown', 'lead', 'renter')
       and not t.automated and t.opted_out_at is null and nullif(btrim(t.number), '') is not null
       and not app.sender_is_automated(t.number, a.body)
       and length(btrim(a.body)) >= 15 and array_length(regexp_split_to_array(btrim(a.body), '\s+'), 1) >= 3
       and not exists (select 1 from phone_activity o where o.thread_id = a.thread_id and o.started_at > a.started_at
                          and ((o.kind = 'text' and o.direction = 'out' and o.sent_by is not null) or (o.kind = 'call' and o.direction = 'out')
                               or (o.kind = 'call' and o.direction = 'in' and not coalesce(o.missed, false))))
       and not exists (select 1 from phone_activity o where o.thread_id = a.thread_id and o.started_at between a.started_at - interval '14 days' and a.started_at
                          and ((o.kind = 'text' and o.direction = 'out' and o.sent_by is not null) or (o.kind = 'call' and o.direction = 'out')))
       and not exists (select 1 from bookings b join renters rn on rn.id = b.renter_id
                        where (b.renter_id = t.renter_id or app.phone_e164(rn.mobile) = app.phone_e164(t.number))
                          and (b.status::text in ('requested', 'offered', 'offer_sent', 'approved', 'confirmed', 'on_rent')
                               or greatest(b.pickup_at, coalesce(b.return_at, b.pickup_at)) > p_now - interval '21 days'))
       and not exists (select 1 from owners o where app.phone_e164(o.phone) = app.phone_e164(t.number))
       and not exists (select 1 from partners p where app.phone_e164(p.phone) = app.phone_e164(t.number))
       and not exists (select 1 from users u where app.phone_e164(u.phone) = app.phone_e164(t.number) and exists (select 1 from user_roles ur where ur.user_id = u.id and ur.role in ('va', 'field', 'admin')))
       and not exists (select 1 from leads x where app.phone_e164(x.phone) = app.phone_e164(t.number) and x.handled_at is null
                        and x.status in ('new', 'contacted', 'qualified') and x.created_at > p_now - interval '7 days')
     order by a.thread_id, a.started_at desc limit 200
  loop
    insert into leads (kind, name, phone, message, payload, source, status)
    values ('contact', nullif(btrim(coalesce(r.name, '')), ''), r.number,
            format('Text on %s: %s', to_char(r.started_at at time zone 'America/Toronto', 'Mon FMDD "at" FMHH12:MI am'), left(btrim(r.body), 500)),
            jsonb_build_object('form', 'text_in', 'activity_id', r.id, 'thread_id', r.thread_id, 'renter_id', r.renter_id), 'text_in', 'new')
    returning id into v_lead;
    update phone_activity set lead_id = v_lead where id = r.id and lead_id is null;
    n := n + 1;
  end loop;
  return n;
end $$;
