-- 7869 (REQ-1469, the owner on Dec 26 2026: "A lot of notifications and alerts are kind of repetitive and redundant."): a renter typed a phone
-- number, got "We have your details" by email and text, and "We have your request" minutes later. The confirmation of something typed on the
-- site now waits 15 minutes and is dropped, channel by channel, when another message reaches the same person first. The instant reply to a
-- text or an email they sent us (REQ-1145) still goes at once.
-- SCHEMA_MARKER 7869.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text, p_times integer) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> p_times then
    raise exception '7869: the text to change is not in % % times: %', p_sig, p_times, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.contact_confirm_at(p_source text) returns timestamptz
language sql stable set search_path to 'public', 'app', 'pg_temp' as $$
  select case when coalesce(p_source, '') like 'inbound:%' then now() else now() + interval '15 minutes' end $$;

select pg_temp.patch_fn('app.contact_confirm(text,text,text,text,text)'::regprocedure,
  '''contact-confirm:'' || v_email || '':'' || app.today(), ''queued'', now(), v_token)',
  '''contact-confirm:'' || v_email || '':'' || app.today(), ''queued'', app.contact_confirm_at(p_source), v_token)', 1);
select pg_temp.patch_fn('app.contact_confirm(text,text,text,text,text)'::regprocedure,
  '''contact-confirm:'' || v_to || '':'' || app.today(), now(), ''queued'', null)',
  '''contact-confirm:'' || v_to || '':'' || app.today(), app.contact_confirm_at(p_source), ''queued'', null)', 1);

-- another message reached them first: the waiting confirmation is not needed
create function app.contact_confirm_drop(p_email text, p_phone text) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if p_email is not null then
    update notification_outbox set status = 'skipped', status_reason = 'Another email reached them first'
     where code = 'contact_confirm' and status = 'queued' and send_after > now() and lower(to_address) = lower(p_email);
  end if;
  if p_phone is not null then
    update phone_outbox set status = 'skipped', status_reason = 'Another text reached them first'
     where sms_kind = 'contact_confirm' and status = 'queued' and send_after > now() and to_number = p_phone;
  end if;
exception when others then
  raise warning 'contact_confirm_drop: %', sqlerrm;   -- never stops the message that called it
end $$;
revoke all on function app.contact_confirm_drop(text, text) from public, anon, authenticated;

create function app.tg_contact_confirm_drop() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if tg_table_name = 'notification_outbox' then
    if new.code <> 'contact_confirm' and new.category = 'transactional' and new.status = 'queued' and new.send_after <= now() + interval '15 minutes' then
      perform app.contact_confirm_drop(new.to_address, null);
    end if;
  elsif tg_table_name = 'phone_outbox' then
    if new.sms_kind is distinct from 'contact_confirm' and new.status in ('queued', 'sending', 'sent') and new.send_after <= now() + interval '15 minutes' then
      perform app.contact_confirm_drop(null, new.to_number);
    end if;
  elsif new.kind = 'text' and new.direction = 'in' then
    -- they texted us while it waits: it is the instant reply now (REQ-1145)
    update phone_outbox set send_after = now() where sms_kind = 'contact_confirm' and status = 'queued' and send_after > now()
       and to_number = (select t.number from phone_threads t where t.id = new.thread_id);
  elsif new.kind = 'text' and new.direction = 'out' then
    perform app.contact_confirm_drop(null, (select t.number from phone_threads t where t.id = new.thread_id));
  end if;
  return null;
end $$;
revoke all on function app.tg_contact_confirm_drop() from public, anon, authenticated;

create trigger contact_confirm_drop after insert on notification_outbox for each row execute function app.tg_contact_confirm_drop();
create trigger contact_confirm_drop after insert on phone_outbox for each row execute function app.tg_contact_confirm_drop();
create trigger contact_confirm_drop after insert on phone_activity for each row execute function app.tg_contact_confirm_drop();

-- the once-a-day money rule reads the emails too (server_message_facts gave texts and chat only)
select pg_temp.patch_fn('public.server_message_facts(jsonb)'::regprocedure, '''items'', coalesce(',
  '''emails'', coalesce((select jsonb_agg(jsonb_build_object(''dir'', i.dir, ''channel'', i.channel, ''at'', i.at, ''body'', left(i.body, 1600)) order by i.at)
                         from app.msg_items_raw(v_key, 60) i where v_key is not null and i.at > now() - interval ''1 day'' and i.dir in (''in'', ''out'') and i.channel = ''email''), ''[]''::jsonb),
    ''items'', coalesce(', 1);
