-- 6413 (REQ-865, Abbas Dec 11 21:05 UTC): "the notifications change to being a group of people that it's sent to ... it shouldn't be telling me
-- that it's sent to [person 68] P and then listing all of the staff that it's sent to. Just simply say it's sent to all staff."
-- One word for a group, never the names: app.audience_label turns a notification audience into "All Sales", "All owners", "All staff" ...
-- The four lead alerts (new lead, unfinished request, owner lead, hot visitor) and their burst notice now end with "Sent to All Sales." when they go
-- to the group (an alert for a person someone already works still goes to that person and the Admins, and says nothing about a group).
-- The mirror of what goes out to owners and investors ("Sent to <name>") says "Sent to All owners" when the same notice went to more than one of them.
-- SCHEMA_MARKER 6413.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6413: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.audience_label(p_audience text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_audience
    when 'staff_va_sales' then 'All Sales'
    when 'staff_va_cs' then 'All Customer service'
    when 'staff_va_finance' then 'All Finance'
    when 'staff_va_fleet' then 'All Fleet'
    when 'staff_admin' then 'All Admins'
    when 'staff_field' then 'All Field staff'
    when 'owner' then 'All owners'
    when 'investor' then 'All investors'
    when 'renter' then 'All renters'
    else 'All staff' end
$$;
revoke all on function app.audience_label(text) from public, anon, authenticated;
grant execute on function app.audience_label(text) to service_role;

-- the lead alerts say it once, as a group
select pg_temp.patch_fn('app.lead_alert_emit(text,text,uuid,text,text,text,jsonb)'::regprocedure,
  $o$'alert_body', 'Open Leads to see them all and who is on each.'));$o$,
  $n$'alert_body', 'Open Leads to see them all and who is on each. Sent to ' || app.audience_label('staff_va_sales') || '.'));$n$);
select pg_temp.patch_fn('app.lead_alert_emit(text,text,uuid,text,text,text,jsonb)'::regprocedure,
  $o$jsonb_build_object('alert_title', left(p_title, 140), 'alert_body', left(coalesce(p_body, ''), 240)) || coalesce(p_extra, '{}'::jsonb)$o$,
  $n$jsonb_build_object('alert_title', left(p_title, 140),
                        'alert_body', left(coalesce(p_body, ''), case when (nullif(p_extra ->> 'assigned_to', '') is null and not (p_entity = 'lead' and exists (select 1 from leads l where l.id = p_id and app.person_handler(null, l.email, l.phone, l.id) is not null))) then 210 else 240 end)
                                      || case when (nullif(p_extra ->> 'assigned_to', '') is null and not (p_entity = 'lead' and exists (select 1 from leads l where l.id = p_id and app.person_handler(null, l.email, l.phone, l.id) is not null))) then ' Sent to ' || app.audience_label('staff_va_sales') || '.' else '' end)
    || coalesce(p_extra, '{}'::jsonb)$n$);

-- the owner and investor mirror: one person by name, a group by its label
select pg_temp.patch_fn('app.sa_outbox_mirror()'::regprocedure,
  $o$'Sent to ' || coalesce(nullif(new.to_name, ''), new.audience) || ': '$o$,
  $n$'Sent to ' || case when exists (select 1 from notification_outbox o where o.code = new.code and o.audience = new.audience
                                      and o.id <> new.id and o.created_at > new.created_at - interval '10 minutes')
                        then app.audience_label(new.audience) else coalesce(nullif(new.to_name, ''), new.audience) end || ': '$n$);
