-- 5843 (REQ-340, the owner, Oct 26: "automated campaigns to recruit car owners"): one email or text to many owner
-- recruitment leads at once, under the anti-spam law (CASL). Record: docs/changes/2026-12-04-tw6jrh-w5.md.
--
-- The consent log, its rules and the single message are 0167's (recruit_consents, app.recruit_consent_state,
-- app.recruit_send: consent in the log, CarmaCars named, the mailing address, the unsubscribe link, STOP on texts,
-- Program settings recruit_outreach_enabled off until the lawyer confirms). This adds the campaign:
--   recruit_campaigns       each campaign: the channel, the subject and words, the leads it was for (a status), who sent
--                           it, how many went and how many were held back and why. Kept as the campaign's record.
--   recruit_messages        gains campaign_id: each message of a campaign, with the consent it relied on (0167).
--   recruit_campaign_preview (admin_read): before sending, how many leads the consent log allows and why the others not.
--   recruit_campaign_send   (admin_do): app.recruit_send for each lead the log allows (each one checked again, one
--                           savepoint each, so one refusal never stops the rest); nothing goes to a lead without consent,
--                           withdrawn, unsubscribed or marked do not contact. A double send is refused: the same
--                           campaign id (the form's, set when the page is drawn) twice, or the same words by the same
--                           channel within 10 minutes.
-- No applied migration is edited.

create table recruit_campaigns (
  id          uuid primary key default gen_random_uuid(),
  channel     text not null check (channel in ('email', 'text')),
  subject     text check (char_length(subject) <= 200),
  body        text not null check (length(btrim(body)) between 1 and 4000),
  lead_status text not null default 'open' check (lead_status in ('open', 'new', 'contacted', 'qualified', 'all')),
  sent        integer not null default 0,
  held        integer not null default 0,
  held_reasons jsonb not null default '{}'::jsonb,
  sent_by     uuid references users (id),
  created_at  timestamptz not null default now()
);
alter table recruit_campaigns enable row level security;
create policy admin_all on recruit_campaigns for select to authenticated using (app.is_admin());
create trigger audit_recruit_campaigns after insert or update or delete on recruit_campaigns for each row execute function app.audit_row();
comment on table recruit_campaigns is 'Owner recruitment campaigns (5843, REQ-340): one email or text to many recruitment leads; each message went only where the consent log (0167) allowed it. sent and held, and the reasons held.';

alter table recruit_messages add column if not exists campaign_id uuid references recruit_campaigns (id);
create index if not exists recruit_messages_campaign on recruit_messages (campaign_id) where campaign_id is not null;

-- the leads a campaign is for: owner recruitment leads not marked do not contact, by status
create function app.recruit_campaign_leads(p_status text) returns setof leads
language sql stable security definer set search_path = public, app, pg_temp as $$
  select l.* from leads l
   where l.kind = 'owner_recruit' and l.do_not_contact_at is null and l.merged_into is null
     and case coalesce(p_status, 'open') when 'all' then true when 'open' then l.status in ('new', 'contacted', 'qualified') else l.status = p_status end
   order by l.created_at
$$;

create function app.recruit_campaign_preview(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_channel text := coalesce(p ->> 'channel', 'email');
begin
  perform app.assert_admin(p_by);
  if v_channel not in ('email', 'text') then raise exception 'Choose email or text' using errcode = '22023'; end if;
  return (with st as (select app.recruit_consent_state(l.id, v_channel) x from app.recruit_campaign_leads(p ->> 'lead_status') l)
    select jsonb_build_object('enabled', (app.settings()).recruit_outreach_enabled, 'channel', v_channel,
      'leads', (select count(*) from st), 'allowed', (select count(*) from st where coalesce((x ->> 'allowed')::boolean, false)),
      'held', (select coalesce(jsonb_object_agg(r, n), '{}'::jsonb) from (select coalesce(x ->> 'reason', 'Not allowed') r, count(*) n from st
                where not coalesce((x ->> 'allowed')::boolean, false) group by 1) h)));
end $$;

create function app.recruit_campaign_send(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  c recruit_campaigns;
  l leads;
  v_channel text := coalesce(p ->> 'channel', '');
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_state jsonb;
  v_reason text;
  v_held jsonb := '{}'::jsonb;
  v_sent integer := 0;
  v_out jsonb;
begin
  perform app.assert_admin(p_by);
  if not (app.settings()).recruit_outreach_enabled then raise exception 'Recruitment messages are off in Program settings' using errcode = '22023'; end if;
  if v_channel not in ('email', 'text') then raise exception 'Choose email or text' using errcode = '22023'; end if;
  if length(btrim(coalesce(p ->> 'body', ''))) = 0 then raise exception 'Write the message' using errcode = '22023'; end if;
  -- one send at a time, and never the same campaign twice
  perform pg_advisory_xact_lock(hashtext('recruit_campaign_send'));
  if v_id is not null and exists (select 1 from recruit_campaigns x where x.id = v_id) then
    raise exception 'This campaign was already sent' using errcode = '23505';
  end if;
  if exists (select 1 from recruit_campaigns x where x.channel = v_channel and x.body = btrim(p ->> 'body') and x.created_at > now() - interval '10 minutes') then
    raise exception 'The same message went by % less than 10 minutes ago: it is not sent twice', case v_channel when 'email' then 'email' else 'text' end using errcode = '23505';
  end if;
  insert into recruit_campaigns (id, channel, subject, body, lead_status, sent_by)
  values (coalesce(v_id, gen_random_uuid()), v_channel, nullif(btrim(p ->> 'subject'), ''), btrim(p ->> 'body'), coalesce(nullif(p ->> 'lead_status', ''), 'open'), p_by)
  returning * into c;
  for l in select * from app.recruit_campaign_leads(c.lead_status) loop
    v_state := app.recruit_consent_state(l.id, v_channel);
    if not coalesce((v_state ->> 'allowed')::boolean, false) then
      v_reason := coalesce(v_state ->> 'reason', 'Not allowed');
    else
      begin
        v_out := app.recruit_send(p_by, jsonb_build_object('lead', l.id, 'channel', v_channel, 'subject', c.subject, 'body', c.body, 'template', 'campaign'));
        update recruit_messages set campaign_id = c.id where id = (v_out ->> 'id')::uuid;
        v_sent := v_sent + 1;
        v_reason := null;
      exception when others then
        v_reason := regexp_replace(sqlerrm, '^Not sent: ', '');
      end;
    end if;
    if v_reason is not null then v_held := jsonb_set(v_held, array[v_reason], to_jsonb(coalesce((v_held ->> v_reason)::int, 0) + 1)); end if;
  end loop;
  update recruit_campaigns set sent = v_sent, held = (select coalesce(sum(value::int), 0) from jsonb_each_text(v_held)), held_reasons = v_held
   where id = c.id returning * into c;
  return to_jsonb(c);
end $$;

create function app.recruit_campaigns_read(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_by);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'channel', c.channel, 'subject', c.subject, 'body', c.body, 'lead_status', c.lead_status,
      'sent', c.sent, 'held', c.held, 'held_reasons', c.held_reasons, 'sent_by', (select u.full_name from users u where u.id = c.sent_by), 'created_at', c.created_at)
      order by c.created_at desc), '[]'::jsonb) from (select * from recruit_campaigns order by created_at desc limit 50) c);
end $$;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5843;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (p_call = 'admin_read' and p_name in ('recruit_campaign_preview', 'recruit_campaigns')) or (p_call = 'admin_do' and p_name = 'recruit_campaign_send') then
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'recruit_campaign_preview' then app.recruit_campaign_preview(p_user, coalesce(p, '{}'::jsonb))
                       when 'recruit_campaigns' then app.recruit_campaigns_read(p_user) else app.recruit_campaign_send(p_user, coalesce(p, '{}'::jsonb)) end;
  end if;
  return app.door_pre5843(p_user, p_aal, p_call, p_name, p);
end $$;
do $$
declare g text;
begin
  revoke all on function app.door(uuid, text, text, text, jsonb) from public, anon, authenticated;
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.door_pre5843(uuid, text, text, text, jsonb)'::regprocedure, 'execute') then
      execute format('grant execute on function app.door(uuid, text, text, text, jsonb) to %I', g);
    end if;
  end loop;
end $$;

revoke all on function app.recruit_campaign_leads(text), app.recruit_campaign_preview(uuid, jsonb), app.recruit_campaign_send(uuid, jsonb), app.recruit_campaigns_read(uuid)
  from public, anon, authenticated;
grant execute on function app.recruit_campaign_leads(text), app.recruit_campaign_preview(uuid, jsonb), app.recruit_campaign_send(uuid, jsonb), app.recruit_campaigns_read(uuid)
  to service_role;
