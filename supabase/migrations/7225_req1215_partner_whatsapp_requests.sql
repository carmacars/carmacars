-- 7225 (REQ-1215): a request for a partner's car (01 Motors, Sauga City Rentals) is posted by itself to that partner's WhatsApp
-- group, the way staff did it by hand. The post names ONLY the car and the dates: never the renter, an address, a price or any
-- contact detail (REQ-613).
--   partners.whatsapp_group_name   the exact name of the partner's WhatsApp group; empty: nothing is posted for that partner
--   partner_wa_posts               one row per request and partner (the unique key stops a second post when a request
--                                  goes back to requested after an expired offer, or its dates change)
--   app.partner_wa_queue()         trigger on bookings: a booking that is 'requested' on a partner car queues its post
--   server_partner_wa_pending()    the posts the server poster (infra/vps/wa-relay) must send now, oldest first
--   server_partner_wa_done()       the poster's answer: sent, or not yet (retried every 10 minutes for 2 hours, then an Admin To do)
-- A post older than 6 hours is never sent: a late "new request" for dates a person already handled would mislead the partner.
set local check_function_bodies = off;

alter table partners add column whatsapp_group_name text check (whatsapp_group_name is null or length(btrim(whatsapp_group_name)) between 1 and 100);
comment on column partners.whatsapp_group_name is '7225 (REQ-1215): the exact name of the partner''s WhatsApp group (the CarmaCars number must be in it). Empty: no automatic posts.';

-- Admin > Partners > Edit saves the group name (app.partner_save, 0046; create or replace keeps its grants)
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7225: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.partner_save(uuid, jsonb)'::regprocedure,
  $o$           status = coalesce(nullif(p ->> 'status', ''), status),$o$,
  $n$           whatsapp_group_name = case when p ? 'whatsapp_group_name' then nullif(btrim(p ->> 'whatsapp_group_name'), '') else whatsapp_group_name end,
           status = coalesce(nullif(p ->> 'status', ''), status),$n$);

create table partner_wa_posts (
  id            uuid primary key default gen_random_uuid(),
  booking_id    uuid not null references bookings (id) on delete cascade,
  partner_id    uuid not null references partners (id) on delete cascade,
  group_name    text not null,
  body          text not null,
  created_at    timestamptz not null default now(),
  next_try_at   timestamptz not null default now(),
  tries         integer not null default 0,
  last_error    text,
  sent_at       timestamptz,
  failed_at     timestamptz,
  unique (booking_id, partner_id)
);
create index partner_wa_posts_partner_idx on partner_wa_posts (partner_id);
alter table partner_wa_posts enable row level security;
revoke all on table partner_wa_posts from public, anon, authenticated;
grant select, insert, update, delete on table partner_wa_posts to service_role;
create policy admin_all on partner_wa_posts for all to authenticated using (app.is_admin()) with check (app.is_admin());
comment on table partner_wa_posts is '7225 (REQ-1215): posts to partner WhatsApp groups. Server only (the definer functions below).';

-- the text: the car and the dates, nothing else
create function app.partner_wa_text(p_booking uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select concat_ws(E'\n', 'New request for a car of yours',
           'Car: ' || concat_ws(' ', case when v.year_approximate then null else v.year::text end, v.make, v.model, nullif(v.trim, '')),
           'Pickup: ' || to_char(b.pickup_at at time zone 'America/Toronto', 'Dy, Mon FMDD, YYYY, FMHH12:MI a.m.'),
           'Return: ' || to_char(b.return_at at time zone 'America/Toronto', 'Dy, Mon FMDD, YYYY, FMHH12:MI a.m.'))
    from bookings b join vehicles v on v.id = b.vehicle_id where b.id = p_booking
$$;

create function app.partner_wa_queue() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  p partners;
begin
  if new.status::text <> 'requested' or new.booking_type::text = 'owner' then return new; end if;
  select pr.* into p from vehicles v join partners pr on pr.id = v.partner_id
   where v.id = new.vehicle_id and v.supply_type = 'partner' and nullif(btrim(pr.whatsapp_group_name), '') is not null;
  if p.id is null then return new; end if;
  insert into partner_wa_posts (booking_id, partner_id, group_name, body)
  values (new.id, p.id, btrim(p.whatsapp_group_name), app.partner_wa_text(new.id))
  on conflict (booking_id, partner_id) do nothing;
  return new;
end $$;
create trigger bookings_partner_wa after insert or update of status on bookings
  for each row execute function app.partner_wa_queue();

create function public.server_partner_wa_pending() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'group', group_name, 'text', body) order by created_at), '[]'::jsonb)
    from (select * from partner_wa_posts
           where sent_at is null and failed_at is null and next_try_at <= now() and created_at > now() - interval '6 hours'
           order by created_at limit 20) q
$$;

create function public.server_partner_wa_done(p_id uuid, p_ok boolean, p_error text default null) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r partner_wa_posts;
begin
  select * into r from partner_wa_posts where id = p_id for update;
  if r.id is null or r.sent_at is not null then return; end if;
  if p_ok then
    update partner_wa_posts set sent_at = now(), last_error = null where id = p_id;
    return;
  end if;
  update partner_wa_posts set tries = tries + 1, last_error = left(coalesce(p_error, 'not sent'), 200), next_try_at = now() + interval '10 minutes',
         failed_at = case when tries + 1 >= 12 then now() end
   where id = p_id returning * into r;
  if r.failed_at is not null then
    perform app.raise_task('partner_wa_failed', 'A partner was not told about a request in WhatsApp',
      format('The post to the WhatsApp group "%s" failed after 12 tries (%s). Tell the partner by hand and check the group name on the partner page.', r.group_name, coalesce(r.last_error, 'no reason given')),
      p_booking => r.booking_id, p_priority => 'high', p_queue => 'admin', p_dedupe => 'partner_wa_failed:' || r.booking_id::text);
  end if;
end $$;

revoke all on function app.partner_wa_text(uuid), app.partner_wa_queue() from public, anon, authenticated;
grant execute on function app.partner_wa_text(uuid), app.partner_wa_queue() to service_role;
revoke all on function public.server_partner_wa_pending(), public.server_partner_wa_done(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.server_partner_wa_pending(), public.server_partner_wa_done(uuid, boolean, text) to service_role;
comment on function public.server_partner_wa_pending() is 'Posts for partner WhatsApp groups that are due (7225, REQ-1215). Server only.';
