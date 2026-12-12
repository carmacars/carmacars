-- 6630 (REQ-1062, Dec 12): a text nobody answers becomes a Sales lead, as a missed call already does.
-- Dec 9 a past renter texted "I want to rent a car from 23-27"; no lead and no call-back came of it (only missed calls were
-- turned into leads by app.sales_leads_sync), and the first reply went out three days later.
-- Now sales_leads_sync also makes a lead (source text_in) from an inbound text that no staff member has answered for 15 minutes,
-- from a number with no live booking, no staff or owner record and no open lead, never a code or a machine sender (REQ-814),
-- nor a number that opted out. One lead per thread; routing, alerts and the call-first rule are the lead's own.
-- SCHEMA_MARKER 6630. No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

alter function app.sales_leads_sync(timestamptz) rename to sales_leads_sync_pre6630;
create function app.sales_leads_sync(p_now timestamptz default now()) returns integer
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
       and t.staff_user_id is null and t.owner_id is null and not t.automated and t.opted_out_at is null and nullif(btrim(t.number), '') is not null
       and not app.sender_is_automated(t.number, a.body)
       and not exists (select 1 from phone_activity o where o.thread_id = a.thread_id and o.started_at > a.started_at
                          and ((o.kind = 'text' and o.direction = 'out' and o.sent_by is not null) or (o.kind = 'call' and o.direction = 'out')
                               or (o.kind = 'call' and o.direction = 'in' and not coalesce(o.missed, false))))
       and not exists (select 1 from bookings b join renters rn on rn.id = b.renter_id
                        where (b.renter_id = t.renter_id or app.phone_e164(rn.mobile) = app.phone_e164(t.number))
                          and b.status::text in ('requested', 'offered', 'offer_sent', 'approved', 'confirmed', 'on_rent'))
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
select pg_temp.copy_grants('app.sales_leads_sync(timestamptz)'::regprocedure, 'app.sales_leads_sync_pre6630(timestamptz)'::regprocedure);

-- the source name on the lead list
alter function app.sl_source(leads) rename to sl_source_pre6630;
create function app.sl_source(l leads) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when l.source = 'text_in' then 'Text nobody answered' else app.sl_source_pre6630(l) end
$$;
select pg_temp.copy_grants('app.sl_source(leads)'::regprocedure, 'app.sl_source_pre6630(leads)'::regprocedure);
