-- REQ-1280 (Dec 22, BR-503): a salesperson's email to a lead.
--   1. No practical length limit: 20,000 characters (was 3,000).
--   2. The lead stays the salesperson's: the first one to email it is assigned to it (no claim to run out).
--   3. When the person writes back, whoever emailed them last is alerted, with a link to that lead.

create or replace function app.lead_email_reply(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  l leads;
  v_body text := btrim(coalesce(p ->> 'body', ''));
  v_id uuid;
begin
  l := app.sl_lead_for(p_by, (p ->> 'lead')::uuid, true);
  if nullif(btrim(coalesce(l.email, '')), '') is null then raise exception 'This lead has no email address' using errcode = '22023'; end if;
  if length(v_body) < 2 then raise exception 'Write your reply' using errcode = '22023'; end if;
  if length(v_body) > 20000 then raise exception 'Keep the reply under 20,000 characters' using errcode = '22023'; end if;
  if cardinality(app.contact_leaks(v_body)) > 0 then
    raise exception 'Take the phone number or email address out of the reply. We never send one to a customer.' using errcode = '23514';
  end if;
  -- the claim rules and the contact log are a call's or text's (it claims the lead when nobody has)
  perform app.lead_contact(p_by, jsonb_build_object('lead', l.id, 'channel', 'email', 'note', 'Replied by email'));
  if coalesce(app.user_va_has(p_by, 'sales'), false) and not coalesce(app.user_is_admin(p_by), false) then
    update leads set assigned_to = p_by, updated_at = now() where id = l.id and assigned_to is null;
  end if;
  v_id := gen_random_uuid();
  perform app.emit_event('sales_lead_reply', 'lead_reply', v_id,
    jsonb_build_object('to', lower(btrim(l.email)), 'first_name', coalesce(nullif(split_part(btrim(coalesce(l.name, '')), ' ', 1), ''), 'there'),
                       'subject', left(coalesce(nullif(btrim(l.payload ->> 'subject'), ''), 'your question'), 200), 'answer', v_body),
    'sales_lead_reply:' || v_id);
  return jsonb_build_object('lead', l.id, 'sent', true);
end $$;

insert into staff_alert_rules (rule, label, grp, who, tier, topic, wired, fixed, hint, sort, pref_type) values
  ('lead_email_replied', 'A lead you emailed wrote back', 'Sales', '{assigned}', 'normal', 'leads', true, false,
   '7400: an email from a lead reaches the salesperson who last emailed them.', 53, 'staff_system')
on conflict (rule) do nothing;

alter function app.email_lead_capture(jsonb) rename to email_lead_capture_pre7400;
create function app.email_lead_capture(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r jsonb := app.email_lead_capture_pre7400(p);
  v_from text := lower(btrim(coalesce(p ->> 'from', '')));
  t record;
begin
  if coalesce(r ->> 'ok', 'true') = 'false' or coalesce(r ->> 'duplicate', 'false') = 'true' then return r; end if;
  select l.id, l.name, c.by_user into t
    from lead_contacts c join leads l on l.id = c.lead_id
   where c.channel = 'email' and c.note = 'Replied by email' and lower(l.email) = v_from and l.id::text is distinct from r ->> 'lead_id'
   order by c.at desc, c.id desc limit 1;
  if t.id is null then return r; end if;
  begin
    perform app.staff_alert('lead_email_replied', 'lead', t.id, 'reply:' || md5(coalesce(p ->> 'ref', p ->> 'body', '')),
      left(format('%s wrote back', coalesce(nullif(btrim(t.name), ''), 'A lead you emailed')), 140),
      left(coalesce(nullif(btrim(p ->> 'body'), ''), p ->> 'subject', ''), 240),
      jsonb_build_object('assigned_to', t.by_user, 'path_staff', '/staff/sales-leads/' || t.id, 'path_admin', '/admin/sales-leads/' || t.id));
  exception when others then raise warning 'lead reply alert not sent for %: %', t.id, sqlerrm;
  end;
  return r;
end $$;
revoke all on function app.email_lead_capture_pre7400(jsonb), app.email_lead_capture(jsonb) from public, anon, authenticated;
grant execute on function app.email_lead_capture(jsonb) to service_role;
