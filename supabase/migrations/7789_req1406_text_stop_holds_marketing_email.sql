-- REQ-1406: somebody who texted STOP gets no marketing email either. One place answers "may this address get marketing email":
-- app.email_suppressed(address, true), read by the campaigns, the holiday greetings, the follow-ups and the outbox guard. Emails about
-- a booking, a payment or the account still go. A START text, or staff allowing texts again, ends it.
set search_path = public, app, extensions, pg_catalog;

create function app.email_texted_stop(p_email text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  with a as (select lower(btrim(p_email)) as email),
  r as (select x.id, x.mobile, x.sms_opt_out_at from renters x, a where lower(btrim(coalesce(x.email, ''))) = a.email and a.email <> ''
        union select x.id, x.mobile, x.sms_opt_out_at from renters x join users u on u.id = x.user_id, a where lower(u.email) = a.email),
  n as (select app.phone_e164(r.mobile) as number from r
        union select app.phone_e164(u.phone) from users u, a where lower(u.email) = a.email
        union select app.phone_e164(l.phone) from leads l, a where lower(l.email) = a.email)
  select exists (select 1 from r where r.sms_opt_out_at is not null)
      or exists (select 1 from phone_threads t join r on r.id = t.renter_id where t.opted_out_at is not null)
      or exists (select 1 from phone_threads t join n on n.number = t.number where t.opted_out_at is not null)
$$;
revoke all on function app.email_texted_stop(text) from public, anon, authenticated;
grant execute on function app.email_texted_stop(text) to service_role;

create or replace function app.email_suppressed(p_email text, p_marketing boolean) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from email_suppressions s
                  where s.email = lower(btrim(p_email)) and s.lifted_at is null
                    and (s.scope = 'all' or p_marketing))
      or (coalesce(p_marketing, false) and app.email_texted_stop(p_email))
$$;

-- the unsubscribe page asks about the email list alone: a text STOP must not hide its button
create or replace function app.unsubscribe_token_info(p_token uuid)
returns table(valid boolean, masked_email text, code text, already_unsubscribed boolean)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select true,
         left(o.to_address, 1) || '***' || substr(o.to_address, strpos(o.to_address, '@')),
         o.code,
         exists (select 1 from email_suppressions s where s.email = lower(btrim(o.to_address)) and s.lifted_at is null)
    from notification_outbox o where o.unsubscribe_token = p_token
  union all
  select false, null, null, false
   where not exists (select 1 from notification_outbox o where o.unsubscribe_token = p_token)
$$;
