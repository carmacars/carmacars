-- 6404 (REQ-874, REQ-865): other salespeople see who handles a lead, and a person is one lead whatever they did.
-- The owner:
--   REQ-874 (Dec 7): "If there is a lead or a booking or a request or an offer out from a different salesperson, then other
--     salespeople should be able to still see that, but they should be able to see that ... is being handled by whatever other
--     salesperson, so that they have some more information."
--   REQ-865 (Dec 7): "Leads need to be combined by the renter, not by action. So for example, a hot visitor should not be combined
--     with a request, because I just sent back an offer on a request, but all the salespeople were notified of a hot visitor,
--     which is the same person ... combine leads as individuals, as people."
-- 1. 5770 hid a lead another salesperson claims (not listed, page not found). It is listed now, with the claim shown ("Claimed by
--    X until 3:15 pm"); the buttons stay off for everyone else (the claim guard of 5770 is unchanged). Requests and offers already
--    show who answers them (RequestsQueue: "Handled by").
-- 2. app.person_handler: the salesperson who already works a person: the one answering their open request, the one whose offer is
--    out, or the holder of their open lead (matched by user, email or phone).
-- 3. A new-lead, unfinished-request or hot-visitor alert about a person someone already works goes to that person and the Admins,
--    not to every salesperson; the wave job that widens a lead's alert to managers and then all Sales skips it.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6404: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. a claimed lead stays visible
select pg_temp.patch_fn('app.sl_route_ok(uuid, leads, timestamptz)'::regprocedure,
  '      or (not exists (select 1 from lead_claims c where c.lead_id = l.id and c.claimed_by <> p_user and c.expires_at > p_now)
          and case when',
  '      or (case when');   -- 6404 (REQ-874): another person''s claim no longer hides the lead

-- ================================================================ 2. who already works this person
create function app.person_handler(p_user uuid, p_email text, p_phone text, p_not_lead uuid default null) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(
    (select coalesce((select c.claimed_by from request_claims c where c.booking_id = b.id and c.expires_at > now()), b.sales_staff_id)
       from bookings b join renters r on r.id = b.renter_id
      where b.status::text in ('requested', 'offered', 'pending_payment') and b.test_at is null
        and ((p_user is not null and r.user_id = p_user)
             or (nullif(btrim(p_email), '') is not null and lower(r.email) = lower(btrim(p_email)))
             or (app.phone_e164(p_phone) is not null and app.phone_e164(r.mobile) = app.phone_e164(p_phone)))
        and coalesce((select c.claimed_by from request_claims c where c.booking_id = b.id and c.expires_at > now()), b.sales_staff_id) is not null
      order by b.requested_at desc nulls last limit 1),
    (select app.lead_holder(l.id) from leads l
      where l.id is distinct from p_not_lead and l.merged_into is null and l.handled_at is null and l.status in ('new', 'contacted', 'qualified')
        and ((nullif(btrim(p_email), '') is not null and lower(l.email) = lower(btrim(p_email)))
             or (app.phone_e164(p_phone) is not null and app.phone_e164(l.phone) = app.phone_e164(p_phone)))
        and app.lead_holder(l.id) is not null
      order by l.created_at desc limit 1))
$$;
revoke all on function app.person_handler(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function app.person_handler(uuid, text, text, uuid) to service_role;

-- ================================================================ 3. the alerts follow the person
-- a lead alert about a person someone already works carries that person as assigned_to (the alert goes to them and the Admins)
select pg_temp.patch_fn('app.lead_alert_emit(text, text, uuid, text, text, text, jsonb)'::regprocedure,
  'coalesce(p_extra, ''{}''::jsonb));
end $function$',
  'coalesce(p_extra, ''{}''::jsonb)
    || case when p_entity = ''lead'' and nullif(p_extra ->> ''assigned_to'', '''') is null
            then coalesce((select jsonb_build_object(''assigned_to'', h) from (select app.person_handler(null, l.email, l.phone, l.id) h from leads l where l.id = p_id) x where h is not null), ''{}''::jsonb)
            else ''{}''::jsonb end);   -- 6404 (REQ-865)
end $function$');
select pg_temp.patch_fn('app.lead_alert_users_pre5770(text, jsonb)'::regprocedure,
  '    when p_code = ''staff_hot_visitor'' then array[''cs'', ''sales'']',
  '    when p_code = ''staff_hot_visitor'' and v_holder is null then array[''cs'', ''sales'']
    when p_code = ''staff_hot_visitor'' then array[]::text[]');
select pg_temp.patch_fn('app.lead_alert_users_pre5770(text, jsonb)'::regprocedure,
  'p_code in (''staff_lead_new'', ''staff_request_unfinished'', ''staff_owner_lead_new'')
           and app.staff_fully_onboarded(u.id)',
  'p_code in (''staff_lead_new'', ''staff_request_unfinished'', ''staff_owner_lead_new'', ''staff_hot_visitor'')
           and app.staff_fully_onboarded(u.id)');
-- the hot visitor who is a person already worked
select pg_temp.patch_fn('app.hot_visitor_alert()'::regprocedure,
  '      jsonb_build_object(''session_id'', new.id));',
  '      jsonb_build_object(''session_id'', new.id) || coalesce((select jsonb_build_object(''assigned_to'', h) from (select app.person_handler(new.user_id, new.known_email, null) h) x where h is not null), ''{}''::jsonb));   -- 6404 (REQ-865)');
-- the waves that widen a lead's alert skip a lead whose person is already worked
select pg_temp.patch_fn('app.job_lead_waves(timestamptz)'::regprocedure,
  '       and l.assigned_to is null and l.merged_into is null
',
  '       and l.assigned_to is null and l.merged_into is null
       and app.person_handler(null, l.email, l.phone, l.id) is null   -- 6404 (REQ-865)
');
