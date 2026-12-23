-- 7424 (REQ-1235, REQ-1265, REQ-1266, REQ-1267): what the live site still missed for insurance companies after 7362 and 7406 (Dec 23).
--   1. An email from someone at an insurer whose address is not saved (a colleague of the adjuster, the billing desk) was nobody's.
--      It is now the insurer's by the domain of the company's saved addresses, or by a domain that starts with the company's name;
--      the adjuster is set only when the sender's name is theirs. The sender's address is never saved on an adjuster, so nothing is
--      ever sent to it. An email tied to a rental later is looked at again.
--   2. The rates before also count the daily rate of a paid insurer invoice when the rental has no authorized rate on record.
--   3. The claims card of an insurance call stays 15 minutes after the call (3 for other calls) and through a call of up to 90
--      minutes: Quo may report a call placed in its app only once it has ended, and insurers keep people on hold.
-- No applied migration is edited: functions are replaced or patched in place (the patch refuses when the text is not found).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7424: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. whose email it is
-- the company part of an address: "a@cc.intact.net" is intact.net; a personal mailbox is no company
create function app.email_company_domain(p_email text) returns text
language sql immutable as $$
  select case when x.d = any (array['gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.ca', 'outlook.com', 'live.com', 'live.ca', 'msn.com', 'yahoo.com', 'yahoo.ca', 'ymail.com',
                'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'mail.com', 'rogers.com', 'sympatico.ca', 'bell.net', 'shaw.ca', 'telus.net', 'cogeco.ca'])
              then null else x.d end
    from (select substring(lower(btrim(coalesce(p_email, ''))) from '@(?:[a-z0-9-]+\.)*?([a-z0-9-]+\.(?:(?:on|qc|bc|ab|gc|co)\.)?[a-z]{2,})$') as d) x
$$;
comment on function app.email_company_domain(text) is '7424 (REQ-1235): the company domain of an email address, without its subdomains. Null for a personal mailbox.';

create function app.insurer_for_email(p_from text, p_name text, p_booking uuid, p_automated boolean, out insurer_id uuid, out adjuster_id uuid)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_domain text := app.email_company_domain(p_from);
  v_words text[] := array(select w from regexp_split_to_table(lower(coalesce(p_name, '')), '[^[:alpha:]]+') w where length(w) > 1);
  v_booking_insurer uuid := (select b.insurer_id from bookings b where b.id = p_booking);
begin
  if v_domain is null then return; end if;
  -- a renter or an owner who works at an insurer writes for themselves
  if app.comms_renter(p_from, null) is not null
     or exists (select 1 from owners o left join users u on u.id = o.user_id where lower(o.email) = lower(p_from) or lower(u.email) = lower(p_from)) then return; end if;
  select i.id, a.id into insurer_id, adjuster_id
    from insurers i
    left join lateral (select x.id from insurer_adjusters x
                        where x.insurer_id = i.id and x.is_active and cardinality(v_words) >= 2
                          and v_words <@ regexp_split_to_array(lower(coalesce(x.name, '')), '[^[:alpha:]]+')
                        order by x.updated_at desc limit 1) a on true
   where i.is_active
     and (v_domain in (app.email_company_domain(i.claims_email), app.email_company_domain(i.billing_email))
          or exists (select 1 from insurer_adjusters x where x.insurer_id = i.id and x.is_active and app.email_company_domain(x.email) = v_domain)
          or (length(split_part(i.name, ' ', 1)) >= 6 and starts_with(v_domain, lower(split_part(i.name, ' ', 1)))))
     and (not coalesce(p_automated, false) or i.id = v_booking_insurer)
   -- companies of one group share a domain: the rental's insurer, then the adjuster by name, then the latest rental
   order by (i.id is not distinct from v_booking_insurer) desc, (a.id is not null) desc,
            (select max(b.pickup_at) from bookings b where b.insurer_id = i.id) desc nulls last, i.id
   limit 1;
end $$;
comment on function app.insurer_for_email(text, text, uuid, boolean) is '7424 (REQ-1235): the insurer (and the adjuster, by name) of an email from an address not saved, by the company''s domain. An automated email only when its rental is that insurer''s.';

create or replace function app.insurer_email_owner() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_from text := lower(btrim(coalesce(new.from_address, '')));
  g record;
begin
  if new.insurer_id is null then
    select a.id, a.insurer_id into new.adjuster_id, new.insurer_id from insurer_adjusters a where lower(a.email) = v_from and a.is_active limit 1;
  end if;
  if new.insurer_id is null then
    select i.id into new.insurer_id from insurers i where i.is_active and v_from in (lower(coalesce(i.claims_email, '')), lower(coalesce(i.billing_email, ''))) limit 1;
  end if;
  if new.insurer_id is null or (new.adjuster_id is null and new.booking_id is not null) then
    select * into g from app.insurer_for_email(v_from, new.from_name, new.booking_id, new.automated);
    if g.insurer_id is not null then new.insurer_id := g.insurer_id; new.adjuster_id := g.adjuster_id; end if;
  end if;
  return new;
end $$;
drop trigger insurer_email_owner on inbound_emails;
create trigger insurer_email_owner before insert or update of booking_id on inbound_emails for each row execute function app.insurer_email_owner();

create or replace function app.insurer_log_email() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if (new.insurer_id, new.adjuster_id, new.booking_id) is not distinct from (old.insurer_id, old.adjuster_id, old.booking_id) then return null; end if;
    if new.insurer_id is distinct from old.insurer_id then delete from insurer_contact_log where kind = 'email' and source_id = new.id; end if;
  end if;
  if new.insurer_id is not null then
    perform app.insurer_log_contact(new.insurer_id, new.adjuster_id, new.booking_id, 'email', 'Email from them: ' || left(coalesce(nullif(btrim(new.subject), ''), '(no subject)'), 200), new.id, true, null, new.received_at);
  end if;
  return null;
end $$;
drop trigger insurer_log_email on inbound_emails;
create trigger insurer_log_email after insert or update of booking_id on inbound_emails for each row execute function app.insurer_log_email();

-- ================================================================ 2. the rates before, with what the insurer paid
create or replace function app.insurer_rate_history(p_insurer uuid, p_adjuster uuid default null) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with r as (
    select bk.id as booking_id, coalesce(a.class_code, v.class::text) as class_code, a.daily_rate_cents as rate,
           coalesce(a.authorized_on, app.local_date(a.created_at)) as on_day, a.created_at as at, a.seq
      from insurer_authorizations a join bookings bk on bk.id = a.booking_id left join vehicles v on v.id = bk.vehicle_id
     where bk.insurer_id = p_insurer and a.daily_rate_cents is not null and (p_adjuster is null or bk.insurer_adjuster_id = p_adjuster)
    union all
    -- a paid invoice of a rental with no authorized rate: the rental line as sent, its rate or its amount over the days authorized
    select bk.id, coalesce(bk.insurer_authorized_class, v.class::text), l.rate, app.local_date(ii.paid_at), ii.paid_at, 0
      from insurer_invoices ii join bookings bk on bk.id = ii.booking_id left join vehicles v on v.id = bk.vehicle_id
      cross join lateral (select coalesce((e ->> 'rate_cents')::bigint, round((e ->> 'amount_cents')::numeric / nullif(coalesce((e ->> 'quantity')::numeric, bk.insurer_authorized_days), 0))::bigint) as rate
                            from jsonb_array_elements(ii.lines) with ordinality x(e, o)
                           where e ->> 'description' ~* '^(replacement rental|rental charge)' order by o limit 1) l
     where ii.insurer_id = p_insurer and ii.status = 'paid' and ii.paid_at is not null and l.rate > 0 and (p_adjuster is null or bk.insurer_adjuster_id = p_adjuster)
       and not exists (select 1 from insurer_authorizations a where a.booking_id = bk.id and a.daily_rate_cents is not null))
  select coalesce(jsonb_agg(jsonb_build_object('class_code', g.class_code, 'class_label', (select vc.label from vehicle_classes vc where vc.code = g.class_code),
           'lines', g.n, 'bookings', g.bookings, 'min_rate_cents', g.lo, 'max_rate_cents', g.hi, 'last_rate_cents', g.last_rate, 'last_on', g.last_on)
           order by g.class_code nulls last), '[]'::jsonb)
    from (select r.class_code, count(*) as n, count(distinct r.booking_id) as bookings, min(r.rate) as lo, max(r.rate) as hi,
                 (array_agg(r.rate order by r.at desc, r.seq desc))[1] as last_rate, max(r.on_day) as last_on
            from r group by 1) g
$$;

-- ================================================================ 3. the claims card stays long enough to write the note
select pg_temp.patch_fn('app.caller_live_pre7362(uuid, jsonb)'::regprocedure,
  $o$a.started_at > now() - interval '30 minutes'$o$,
  $n$a.started_at > now() - case when t.insurer_id is not null then interval '105 minutes' else interval '30 minutes' end$n$);
select pg_temp.patch_fn('app.caller_live_pre7362(uuid, jsonb)'::regprocedure,
  $o$coalesce(a.ended_at, a.updated_at) > now() - interval '3 minutes'$o$,
  $n$coalesce(a.ended_at, a.updated_at) > now() - case when t.insurer_id is not null then interval '15 minutes' else interval '3 minutes' end$n$);
select pg_temp.patch_fn('app.caller_live_pre7362(uuid, jsonb)'::regprocedure,
  $o$o.ended_at > now() - interval '3 minutes'$o$,
  $n$o.ended_at > now() - case when t.insurer_id is not null then interval '15 minutes' else interval '3 minutes' end$n$);

-- ================================================================ 4. the server's own functions
revoke all on function app.email_company_domain(text), app.insurer_for_email(text, text, uuid, boolean) from public, anon, authenticated;
grant execute on function app.email_company_domain(text), app.insurer_for_email(text, text, uuid, boolean) to service_role;

-- ================================================================ 5. the emails of the last 180 days (the triggers do the work)
update inbound_emails set booking_id = booking_id where adjuster_id is null and received_at > now() - interval '180 days';
