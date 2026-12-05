-- 5652 (REQ-250): every automated text goes from the company number through Quo (there is no other text provider in the code:
-- Twilio is calls only, REQ-729), to Canada and the US only, and at most one reminder text of each kind a booking.
--
-- Owner, Nov 6: "Not real numbers, I want them to use OUR number. | I'm in. Let's stick to quo btw". Rule: "Text volume is trimmed: one
-- reminder, none to international numbers." The check runs where every text passes before it goes (app.text_drop_reason, 3113):
--   1. an automated text (every kind but a staff member's own reply, and the first-touch texts of 5650) to a number that is not +1 and
--      ten digits is dropped, with the reason on the row;
--   2. a reminder text (its kind names a reminder) is dropped when one of that kind was already sent for the same booking.
-- Interpretation of "one reminder": one of each reminder kind a booking; say if the owner meant one reminder text in all.

-- REQ-715 (Done when): "a synthetic call check alerts the Admin when two fail in a row". Two calls placed from the site in a row
-- (within 30 minutes) that both failed to connect raise one Admin To do an hour (task type calls_failing). The same migration holds
-- both rules because it is one train; the second half is below.

set local check_function_bodies = off;

alter function app.text_drop_reason(phone_outbox, timestamptz) rename to text_drop_reason_pre5652;
create function app.text_drop_reason(o phone_outbox, p_now timestamptz default now()) returns text
language plpgsql stable security definer set search_path = public, app as $$
begin
  if (o.kind <> 'staff' or coalesce(o.sms_kind, '') in ('lead_welcome', 'request_welcome')) and o.to_number !~ '^\+1[0-9]{10}$' then
    return 'not sent: an international number (automated texts go to Canada and the US only)';
  end if;
  if o.booking_id is not null and coalesce(o.sms_kind, '') ~ 'reminder'
     and exists (select 1 from phone_outbox x where x.booking_id = o.booking_id and x.sms_kind = o.sms_kind and x.id <> o.id and x.status in ('sending', 'sent')) then
    return 'not sent: one reminder of this kind is enough (one was already sent)';
  end if;
  return app.text_drop_reason_pre5652(o, p_now);
end $$;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description) values
  ('calls_failing', 'admin', 'Calls from the site are failing', 'high', 'none', null,
   'Two calls in a row placed from the site did not connect (REQ-715). Press Test call in Settings > Calls: it names the step that fails (the token, Twilio, the TwiML App or our call handler). Done by itself when a call connects.')
on conflict (task_type) do nothing;

create function app.calls_failing_alert() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.via = 'browser' and new.status = 'failed' and old.status is distinct from 'failed'
     and (select count(*) filter (where x.status = 'failed') from (select status from outbound_calls where via = 'browser' and created_at > now() - interval '30 minutes'
                                                                  order by created_at desc limit 2) x) = 2 then
    perform app.raise_task(p_type => 'calls_failing', p_title => 'Calls from the site are failing: two in a row did not connect', p_queue => 'admin',
                           p_dedupe => 'calls_failing:' || to_char(now() at time zone 'UTC', 'YYYYMMDDHH24'));
  end if;
  return new;
exception when others then
  raise warning 'calls_failing_alert: %', sqlerrm;
  return new;
end $$;
drop trigger if exists outbound_calls_failing on outbound_calls;
create trigger outbound_calls_failing after update of status on outbound_calls for each row execute function app.calls_failing_alert();

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('text_drop_reason', 'text_drop_reason_pre5652', 'calls_failing_alert') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
