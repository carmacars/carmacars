-- REQ-1529: two faults read on Logs > Emails on Jan 1.
-- 1. "124 minutes on average from queued to sent": marketing made at midnight is held until 10 am on purpose, and the wait was
--    counted as slowness. A planned hold now moves the time an email is due; a provider limit or a retry still counts as late.
-- 2. The New Year greeting went to machine and office mailboxes (a payment notice, a government registry, a supplier, our own):
--    old leads from before 7782 hold such addresses. Marketing is for people: checked when a recipient is chosen and when it is queued.
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '% no longer contains: %', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.send_latency()'::regprocedure, $o$  elsif new.status = 'sent' and$o$,
  $n$  elsif tg_table_name = 'notification_outbox' and new.status = 'delayed' and new.sent_at is null and new.send_after > now()
        and to_jsonb(new) ->> 'status_reason' in ('outside the marketing hours', 'another marketing email in the last 2 days',
                                                  'marketing maximum for today', 'paced: one held email an hour per person') then
    -- only the planned stretch: what it had already waited for a limit or a retry still counts
    new.due_at := new.due_at + greatest(interval '0', new.send_after - greatest(old.send_after, now()));
  elsif new.status = 'sent' and$n$);

-- a mailbox no customer reads: a machine, a payment notice's one-time address, or our own, always; a sender we
-- know (email_senders), an insurer or a partner, unless that person rented from us.
create function app.not_a_customer_mailbox(p_email text) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare e text := lower(btrim(coalesce(p_email, '')));
begin
  if app.sender_is_automated(e, null) or app.email_is_our_company(e) or e ~ '@([a-z0-9-]+\.)*(carmacars\.ca|almash\.ca|blindspotcarrental\.ca|interac\.ca)$'
     or e ~ '^blindspotcarrental@' or e ~ '^[0-9a-f]{12,}-[0-9a-f-]{20,}@' then
    return true;
  end if;
  if not ((app.email_sender_known(e)).id is not null
          or exists (select 1 from insurers i where lower(i.billing_email) = e) or exists (select 1 from insurer_adjusters a where lower(a.email) = e)
          or exists (select 1 from partners p where lower(p.email) = e)) then
    return false;
  end if;
  return not exists (select 1 from renters r left join users u on u.id = r.user_id join bookings b on b.renter_id = r.id
                      where e in (lower(btrim(r.email)), lower(btrim(u.email)))
                        and b.booking_type::text <> 'owner' and b.status::text not in ('declined', 'cancelled', 'expired'));
end $$;
revoke all on function app.not_a_customer_mailbox(text) from public, anon, authenticated;
grant execute on function app.not_a_customer_mailbox(text) to service_role;
comment on function app.not_a_customer_mailbox(text) is 'A machine, office or own mailbox: no marketing email goes there (REQ-1529, 8002).';

select pg_temp.patch_fn('app.marketing_can_email(text)'::regprocedure, $o$     and not app.owner_only_email(p_email)$o$,
  $n$     and not app.owner_only_email(p_email)
     and not app.not_a_customer_mailbox(p_email)$n$);

-- every marketing email to a renter, whichever job writes it, is checked once, as it is queued. Somebody who just asked us for a
-- car is answered at any address, and an Admin's own test still arrives.
select pg_temp.patch_fn('app.outbox_marketing_hold()'::regprocedure, $o$  return new;$o$,
  $n$  if new.category = 'marketing' and new.audience = 'renter' and new.status in ('queued', 'delayed')
     and new.code not in ('sales_form_follow_up', 'renter_recovery_request') and app.not_a_customer_mailbox(new.to_address)
     and not exists (select 1 from users u where lower(u.email) = lower(btrim(new.to_address)) and app.user_is_admin(u.id)) then
    new.status := 'suppressed';
    new.status_reason := 'not sent: an office or machine mailbox, no marketing goes there (REQ-1529)';
    new.sms_planned := false;
  end if;
  return new;$n$);
