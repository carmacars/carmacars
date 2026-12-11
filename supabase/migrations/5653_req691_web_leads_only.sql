-- REQ-691 (Dec 11): the welcome email, text and call went to every contact lead, also the ones made from an unfinished form
-- ("Thanks, we got your message" before the person had sent anything), a hot visitor, an expiring booking or a missed call.
-- Now only a message sent on the website (source web) gets them. The rest of app.lead_first_touch is 5650's.
create or replace function app.lead_first_touch() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  c notification_catalogue;
  v_first text := coalesce(nullif(initcap(split_part(btrim(coalesce(new.name, '')), ' ', 1)), ''), 'there');
  v_to text;
  v_due timestamptz;
  o phone_outbox;
begin
  -- only a message the person sent on the website: not an unfinished form, a visitor signal, an expiring booking, a missed call or a chat
  if new.kind not in ('contact', 'owner_program') or new.source <> 'web' or new.status <> 'new' or not s.lead_first_touch_enabled then return new; end if;
  -- 1. the email
  if new.email is not null and btrim(new.email) like '%_@_%._%' then
    select * into c from notification_catalogue where code = 'lead_welcome';
    if c.code is not null then
      insert into notification_outbox (code, category, priority, audience, to_address, to_name, entity, entity_id, payload, dedupe_key, status, send_after)
      values ('lead_welcome', 'transactional', coalesce(c.priority, 2), 'renter', lower(btrim(new.email)), new.name, 'lead', new.id,
              jsonb_build_object('first_name', v_first), 'lead-welcome:' || new.id, 'queued', now())
      on conflict (dedupe_key) do nothing;
    end if;
  end if;
  -- 2. the text and 3. the missed call
  v_to := app.phone_e164(new.phone);
  -- Canada and the US only (REQ-250): nothing goes to an international number
  if v_to ~ '^\+1[0-9]{10}$' then
    v_due := now();
    o := app.phone_outbox_put(v_to,
      'Hi ' || v_first || ', it''s CarmaCars. Thanks for reaching out, we got your message and a real person is on it now. Just reply here if you want to add anything. Save us as a contact: https://carmacars.ca/carmacars.vcf Reply STOP to opt out.',
      'staff', null, null, 'lead_welcome', null, 'lead-text:' || new.id, v_due, 'queued', null);
    if o.thread_id is not null then
      update phone_threads set lead_id = coalesce(lead_id, new.id), match_kind = case when match_kind = 'unknown' then 'lead' else match_kind end where id = o.thread_id;
    end if;
    insert into lead_first_calls (lead_id, to_number, due_at) values (new.id, v_to, v_due) on conflict (lead_id) do nothing;
  end if;
  return new;
exception when others then
  -- a failure here never stops the lead from being saved
  raise warning 'lead_first_touch: %', sqlerrm;
  return new;
end $$;
