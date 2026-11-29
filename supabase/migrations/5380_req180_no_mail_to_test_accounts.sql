-- 5380 (REQ-180): a test account (verify-<name>@carmacars.ca, any @resend.dev inbox) is never sent email, text or push, and an
-- address on the suppression list is never sent to again, however the row got into the queue.
-- The owner, Nov 28: every hour at :30 several "Delivery Status Notification (Failure)" bounces for verify-admin@carmacars.ca
-- reach rent@carmacars.ca. The sender is app.admin_email_digests (5051, called by the 5-minute job of 0583): it inserts the
-- hourly "staff_digest_hourly" row straight into notification_outbox as 'queued', which skips the one place that asks
-- app.email_suppressed (the enqueue of 0018, line 877). The verification Admin has no mailbox and its digest items pile up
-- from the nightly checks, so the digest went out each hour (the 5-minute job's :30 run lands on the hour's second digest slot).
-- The fix is at the one place every row passes, not per email: a BEFORE trigger on the three outboxes.
--   notification_outbox: a row for a test account (its user or its address) or an address on the suppression list (scope all;
--     marketing scope too for a marketing row) is written as 'suppressed' (never queued). Texts-only rows ignore the address list.
--   phone_outbox, push_outbox: a row for a test account's user is 'skipped'.
-- A bounce (SES through app.outbox_record_bounce) already suppresses the address; now every insert path honours that list.
set local check_function_bodies = off;

create or replace function app.outbox_no_test_no_suppressed() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if tg_table_name = 'notification_outbox' then
    if new.status not in ('queued', 'delayed') then return new; end if;
    if app.is_test_user(new.recipient_user_id) or app.is_test_email(new.to_address) then
      new.status := 'suppressed'; new.status_reason := 'test account: no real email, text or push';
    elsif coalesce(new.channel, 'email') in ('email', 'both') and app.email_suppressed(new.to_address, new.category = 'marketing') then
      new.status := 'suppressed'; new.status_reason := 'address suppressed';
    end if;
  elsif new.status in ('queued', 'delayed') and app.is_test_user(new.user_id) then
    new.status := 'skipped';
    if tg_table_name = 'phone_outbox' then new.status_reason := 'test account: no real email, text or push';
    else new.last_error := 'test account: no real email, text or push'; end if;
  end if;
  return new;
exception when others then
  return new; -- this guard never blocks a write
end $$;
revoke all on function app.outbox_no_test_no_suppressed() from public, anon, authenticated;
grant execute on function app.outbox_no_test_no_suppressed() to service_role;

drop trigger if exists zzz_no_test_no_suppressed on notification_outbox;
create trigger zzz_no_test_no_suppressed before insert or update of status, to_address, recipient_user_id on notification_outbox
  for each row execute function app.outbox_no_test_no_suppressed();
drop trigger if exists zzz_no_test_no_suppressed on phone_outbox;
create trigger zzz_no_test_no_suppressed before insert or update of status, user_id on phone_outbox
  for each row execute function app.outbox_no_test_no_suppressed();
drop trigger if exists zzz_no_test_no_suppressed on push_outbox;
create trigger zzz_no_test_no_suppressed before insert or update of status, user_id on push_outbox
  for each row execute function app.outbox_no_test_no_suppressed();

-- what already waits
update notification_outbox set status = 'suppressed', status_reason = 'test account: no real email, text or push'
 where status in ('queued', 'delayed') and (app.is_test_user(recipient_user_id) or app.is_test_email(to_address));
update notification_outbox o set status = 'suppressed', status_reason = 'address suppressed'
 where status in ('queued', 'delayed') and coalesce(channel, 'email') in ('email', 'both') and app.email_suppressed(o.to_address, o.category = 'marketing');
update phone_outbox set status = 'skipped', status_reason = 'test account: no real email, text or push' where status in ('queued', 'delayed') and app.is_test_user(user_id);
update push_outbox set status = 'skipped', last_error = 'test account: no real email, text or push' where status in ('queued', 'delayed') and app.is_test_user(user_id);
