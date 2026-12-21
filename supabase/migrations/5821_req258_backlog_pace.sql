-- 5821 (REQ-258, Nov 6): a held email backlog never floods one inbox.
-- The owner: "I just got flooded with emails, why? | Probs the email backlog. Make sure it's 300 emails per day thing is
-- implemented". Already built and tested (99_email_volume): the day's budgets (300 cap), the claim's priority order
-- (booking, payment and sign-in email first), staff alerts in one digest an hour with 3 urgent ones on their own.
-- Missing: when held email is released (at midnight, or by app.email_release_held) every email due to one person went in
-- the same minute. Now a backlog email (one that waited over an hour) goes to a person at most once an hour, the most
-- important first (priority, then the oldest); the rest of that person's backlog waits an hour at a time. Other people's
-- email is not slowed: the day's total throughput stays as 1750 set it (no hourly pace on the budgets), and fresh
-- email (under an hour old) is never held by this rule. A customer's transactional email (priority 1 and 2: booking,
-- payment, sign-in and account email to renters, owners, insurers and investors) is never paced either: it goes as soon
-- as the day's budget allows. The pace covers staff notices and digests (3, 4) and marketing (5).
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

-- the person's backlog beyond the first email of the hour waits an hour (one statement, before the claim reads the queue)
create function app.email_backlog_pace(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  with due as (
    select o.id, lower(o.to_address) as addr,
           row_number() over (partition by lower(o.to_address) order by o.priority, o.created_at, o.id) as rk
      from notification_outbox o
     where o.status in ('queued', 'delayed') and o.send_after <= p_now and coalesce(o.channel, 'email') = 'email'
       and o.to_address is not null and o.created_at < p_now - interval '1 hour'
       -- booking, payment, sign-in and account email is never paced
       and not (o.category = 'transactional' and coalesce(o.priority, 5) <= 2)
  ), sent_hour as (
    select distinct lower(s.to_address) as addr
      from notification_outbox s
     where s.status in ('sent', 'sending') and s.sent_at > p_now - interval '1 hour'
       and s.created_at < s.sent_at - interval '1 hour' and s.to_address is not null
       and not (s.category = 'transactional' and coalesce(s.priority, 5) <= 2)
  ), held as (
    update notification_outbox o set status = 'delayed', send_after = p_now + interval '1 hour',
           status_reason = 'paced: one held email an hour per person'
      from due d
     where d.id = o.id and (d.rk > 1 or exists (select 1 from sent_hour h where h.addr = d.addr))
    returning 1)
  select count(*) into n from held;
  return n;
end $$;
comment on function app.email_backlog_pace(timestamptz) is 'REQ-258 (5821): a backlog email (over an hour old) goes to a person at most once an hour, priority first; the rest waits an hour. Booking, payment, sign-in and account email (transactional, priority 1 and 2) is never paced.';

alter function app.outbox_claim(integer, timestamptz) rename to outbox_claim_pre5821;
create function app.outbox_claim(p_limit integer default 20, p_now timestamptz default now())
returns table (id uuid, code text, category text, to_address text, to_name text, from_address text, reply_to text, subject text,
               payload jsonb, attempts integer, unsubscribe_url text, template_html text, template_text text)
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.email_backlog_pace(p_now);
  return query select * from app.outbox_claim_pre5821(p_limit, p_now);
end $$;
select pg_temp.copy_grants('app.outbox_claim(integer, timestamptz)'::regprocedure, 'app.outbox_claim_pre5821(integer, timestamptz)'::regprocedure);

revoke all on function app.email_backlog_pace(timestamptz), app.outbox_claim_pre5821(integer, timestamptz) from public, anon, authenticated;
grant execute on function app.email_backlog_pace(timestamptz), app.outbox_claim_pre5821(integer, timestamptz) to service_role;
