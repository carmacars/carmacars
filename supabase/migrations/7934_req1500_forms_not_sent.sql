-- 7934 (REQ-1500, the owner's choice of Jan 1 2027, 5:52 am Toronto: "2 to 4 emails and texts"): somebody who typed in a form and
-- never sent it is followed up too, three times by text and email in turn, after the one email with the link to continue. 7906 left them out.
-- What the anti-spam law asks is put in by the database, never left to the agent: every message to somebody who asked us nothing
-- names CarmaCars, leads to our contact page and carries the way to stop (an unsubscribe link, STOP), and one stop ends both.
-- Tests: supabase/tests/99_r50h2_hotfix.sql (REQ-1500, forms not sent)
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text, p_times integer default 1) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> p_times then raise exception '7934: % does not hold the text % times: %', p_fn, p_times, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

-- a layer (name_preNNNN) has another name on the live database than on a new one: it is found by the text it holds
create or replace function pg_temp.patch_layer(p_name text, p_old text, p_new text) returns void language plpgsql as $$
declare f regprocedure[] := array(select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'app'::regnamespace and p.prokind = 'f' and starts_with(p.proname, p_name) and position(p_old in p.prosrc) > 0);
begin
  if cardinality(f) <> 1 then raise exception '7934: % layers of % hold the text, not one: %', cardinality(f), p_name, left(p_old, 80); end if;
  perform pg_temp.patch_fn(f[1], p_old, p_new);
end $$;

-- 1. The forms that count. An owner's forms have the owners' own follow-ups, a discount game counts once it is claimed, and the phone
-- number box only with its "send me offers" box ticked.
create or replace function app.form_not_sent(l leads) returns boolean language sql immutable as $$
  select l.source = 'unfinished_form' and l.kind in ('contact', 'other')
     and (l.payload ->> 'form' in ('booking_request', 'contact', 'signup') or l.payload ->> 'form' = 'phone_gate' and l.consent_marketing)
$$;

-- 2. Did this person ask us for anything? p_key is 'e:' and an email or 't:' and a phone; everything is looked up for all the emails and phones
-- of that person. True for somebody who typed in a form of the last 45 days, and for an account, with no booking in 24 months and no word to us
-- in 6 (what the law calls an inquiry). Then a message of ours must carry the way to stop.
create or replace function app.asked_us_nothing(p_key text) returns boolean
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  v_mails text[] := array_remove(array[case when left(p_key, 2) = 'e:' then lower(btrim(substr(p_key, 3))) end], null);
  v_tels text[] := array_remove(array[case when left(p_key, 2) = 't:' then app.phone_e164(substr(p_key, 3)) end], null);
  v_renters uuid[]; v_form boolean;
begin
  if cardinality(v_mails) + cardinality(v_tels) = 0 then return false; end if;
  select array_remove(array_agg(distinct x.mail) || v_mails, null), array_remove(array_agg(distinct x.tel) || v_tels, null) into v_mails, v_tels
    from (select lower(btrim(l.email)) as mail, app.phone_e164(l.phone) as tel from leads l where lower(btrim(l.email)) = any (v_mails) or app.phone_e164(l.phone) = any (v_tels)
          union select lower(btrim(r.email)), app.phone_e164(r.mobile) from renters r where lower(btrim(r.email)) = any (v_mails) or app.phone_e164(r.mobile) = any (v_tels)) x;
  if exists (select 1 from owners o where lower(btrim(o.email)) = any (v_mails) or app.phone_e164(o.phone) = any (v_tels))
     or exists (select 1 from users u join user_roles r on r.user_id = u.id where (lower(u.email) = any (v_mails) or app.phone_e164(u.phone) = any (v_tels)) and r.role::text <> 'renter') then return false; end if;
  v_form := exists (select 1 from leads l where app.form_not_sent(l) and l.created_at > now() - interval '45 days' and (lower(btrim(l.email)) = any (v_mails) or app.phone_e164(l.phone) = any (v_tels)));
  v_renters := array(select r.id from renters r where lower(btrim(r.email)) = any (v_mails) or app.phone_e164(r.mobile) = any (v_tels));
  if not v_form and cardinality(v_renters) = 0 then return false; end if;
  return not exists (select 1 from bookings b where b.renter_id = any (v_renters)
                        and (b.status in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent') or greatest(b.created_at, b.return_at) > now() - interval '24 months'))
     and not exists (select 1 from messages m where m.renter_id = any (v_renters) and m.direction = 'inbound' and m.occurred_at > now() - interval '6 months')
     and not exists (select 1 from leads l where (lower(btrim(l.email)) = any (v_mails) or app.phone_e164(l.phone) = any (v_tels)) and l.created_at > now() - interval '6 months'
                        and l.source not in ('unfinished_form', 'visitor_signal', 'discount_game', 'expiring_booking', 'expired_offer'))
     and not exists (select 1 from inbound_emails e where lower(btrim(e.from_address)) = any (v_mails) and not e.automated and e.received_at > now() - interval '6 months')
     and not exists (select 1 from phone_activity p join phone_threads t on t.id = p.thread_id where t.number = any (v_tels) and p.direction = 'in' and p.started_at > now() - interval '6 months')
     and not exists (select 1 from chat_conversations c join chat_messages m on m.conversation_id = c.id
                      where (lower(btrim(c.email)) = any (v_mails) or app.phone_e164(c.phone) = any (v_tels)) and m.sender = 'visitor' and m.at > now() - interval '6 months');
end $$;
-- the same way to stop goes in every follow-up of a form that was not sent, also to somebody who wrote to us two months ago
create or replace function app.carries_stop(p_by uuid, p_key text) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select app.asked_us_nothing(p_key)
      or exists (select 1 from agent_escalations e where e.status = 'running' and e.claimed_by = p_by and e.source = 'routine' and e.source_ref like 'chase:%' and e.title = 'Follow up a form that was not sent'
                    and p_key = any (app.convo_person(split_part(substr(e.source_ref, 7), '@', 1))))
$$;

-- 3. The email: its own code, in the marketing class, so the unsubscribe link, the stop list, the day hours and the daily maximum are the
-- ones of every offer we send.
-- CATALOGUE 7934 START (generated by supabase/seed/gen-catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('sales_form_follow_up', 'renter', '{}'::text[], 'marketing', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', 'Still looking for a car?', 'A short note from CarmaCars.', 'A follow-up of the Sales agent, in the marketing hours', 'REQ-1500 (7934): the Sales agent follows up somebody who typed in a form and did not send it, or who has an account and never asked us anything. The words are the agent''s, checked so they hold no phone number or email address. They asked us nothing, so it is a marketing email with an unsubscribe link, and one stop ends the texts too.', null, '/cars', '[{"name":"answer_text","type":"string"},{"name":"company_address","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"reply_time","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true},{"name":"unsubscribe_url","type":"url"}]'::jsonb, 'templates/sales_form_follow_up.html', 'templates/sales_form_follow_up.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 7934 END
update notification_catalogue set consent_rule = 'implied', over_when = 'hours:48', emitted_by = 'app.email_answer_send (7934): a follow-up of the Sales agent',
       pref_type = (select p.pref_type from notification_catalogue p where p.code = 'marketing_promo') where code = 'sales_form_follow_up';

drop index if exists app_events_lead_reply_to_idx;
create index app_events_lead_reply_to_idx on app_events ((payload ->> 'to'), created_at) where code in ('sales_lead_reply', 'sales_form_follow_up');

select pg_temp.patch_fn('app.email_answer_send(uuid,text,text,text,text)'::regprocedure, $o$v.code = 'sales_lead_reply'$o$, $n$v.code in ('sales_lead_reply', 'sales_form_follow_up')$n$, 2);
select pg_temp.patch_fn('app.email_answer_send(uuid,text,text,text,text)'::regprocedure, $o$  perform app.emit_event('sales_lead_reply', 'lead_reply', v_id,$o$,
$n$  -- 7934: they asked us nothing: our offer email, with the unsubscribe link, never "you wrote to us"
  if app.carries_stop(p_by, 'e:' || v_to) then
    if app.email_suppressed(v_to, true) or not app.has_marketing_consent(null, 'implied') then
      raise exception 'Our offers by email may not go to this address' using errcode = '23514';
    end if;
    perform app.emit_event('sales_form_follow_up', 'lead_reply', v_id,
      jsonb_build_object('to', v_to, 'first_name', coalesce(nullif(split_part(btrim(coalesce(p_name, '')), ' ', 1), ''), 'there'), 'answer', p_body, 'by', p_by),
      'sales_form_follow_up:' || v_id);
    return v_id;
  end if;
  perform app.emit_event('sales_lead_reply', 'lead_reply', v_id,$n$);
select pg_temp.patch_layer('notification_recipients', $o$p_c.code = 'sales_lead_reply'$o$, $n$p_c.code in ('sales_lead_reply', 'sales_form_follow_up')$n$);
select pg_temp.patch_layer('ntf_payload', $o$p_code = 'sales_lead_reply'$o$, $n$p_code in ('sales_lead_reply', 'sales_form_follow_up')$n$);
-- it shows in the conversation, and so counts as a follow-up
select pg_temp.patch_fn('app.msg_items_raw(text,integer)'::regprocedure, $o$v.code = 'sales_lead_reply'$o$, $n$v.code in ('sales_lead_reply', 'sales_form_follow_up')$n$);
select pg_temp.patch_fn('app.msg_items_raw(text,integer)'::regprocedure, $o$  union all
  -- texts and calls
$o$, $n$  union all
  -- 7934: our offer email to an account that never asked us anything
  select 's' || v.id::text, 'out', 'email', v.payload ->> 'answer', null, v.created_at, null::text, (v.payload ->> 'by')::uuid, null::text, null::uuid, null::uuid, (v.payload ->> 'by')::uuid, null
    from app_events v where k = 'r' and v.code = 'sales_form_follow_up'
     and v.payload ->> 'to' = (select lower(btrim(r.email)) from renters r where r.id = v_id)
  union all
  -- texts and calls
$n$);

-- an agent writes to an account that never asked us anything (a visit, 7906): the same email, not a portal notice without a way to stop
select pg_temp.patch_layer('api_msg_reply', $o$  else
    v_out := public.server_msg(p_by, 'portal_reply',$o$, $n$  elsif k = 'r' and exists (select 1 from agent_roles r where r.user_id = p_by) and app.asked_us_nothing('e:' || (select r.email from renters r where r.id = v_id)) then   -- 7934
    perform app.email_answer_send(p_by, r.email, r.legal_name, null, v_body) from renters r where r.id = v_id;
    v_by := 'email';
  else
    v_out := public.server_msg(p_by, 'portal_reply',$n$);

-- 4. The text: who we are, where to reach us, and STOP
create or replace function app.text_with_stop(p_body text) returns text language sql immutable as $$
  select case when regexp_replace(p_body, '(https?://)?(www\.)?carmacars\.ca\S*', '', 'gi') ~* 'carmacars' then '' else 'CarmaCars: ' end || btrim(p_body)
      || case when p_body ~* '\mreply stop\M' then '' else ' Reply STOP to get no more texts.' end
      || case when p_body ~* 'carmacars\.ca/contact' then '' else ' carmacars.ca/contact' end
$$;
select pg_temp.patch_fn('app.api_text_send(uuid,jsonb)'::regprocedure, $o$  return app.api_text_send_pre7338(p_by, a);$o$,
$n$  if not app.staff_number(v_number) and app.carries_stop(p_by, 't:' || v_number) then   -- 7934
    if exists (select 1 from email_suppressions s where s.lifted_at is null and s.reason <> 'bounce'
                  and s.email in (select lower(btrim(l.email)) from leads l where app.phone_e164(l.phone) = v_number union select lower(btrim(r.email)) from renters r where app.phone_e164(r.mobile) = v_number))
       or exists (select 1 from users u left join renters r on r.user_id = u.id where u.marketing_unsubscribed_at is not null and v_number in (app.phone_e164(u.phone), app.phone_e164(r.mobile))) then
      raise exception 'This person unsubscribed from our emails: no text either' using errcode = '23514';
    end if;
    a := jsonb_set(a, '{body}', to_jsonb(app.text_with_stop(a ->> 'body')));
  end if;
  return app.api_text_send_pre7338(p_by, a);$n$);

-- 5. The follow-ups: the last group, after everybody who asked for something
create or replace function app.chase_rank(p_grp text) returns integer language sql immutable as $$ select array_position(array['offer', 'request', 'expired', 'quiet', 'visit', 'lead', 'form'], p_grp) $$;
-- three hours after the form (chase_rows), then a day, then three
select pg_temp.patch_fn('app.chase_gaps(text)'::regprocedure, $o$when 'visit' then '{20 hours,68 hours}'$o$, $n$when 'visit' then '{20 hours,68 hours}' when 'form' then '{20 hours,20 hours,68 hours}'$n$);
-- only forms typed since the follow-ups went live, and never one older than ten days: the day this goes live writes to no old list
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$and (m.source <> 'discount_game' or m.consent_marketing))
  ), who as$o$, $n$and (m.source <> 'discount_game' or m.consent_marketing))
    union all
    -- typed in a form and never sent it (7934, the owner's choice): never an address of staff, an owner, an insurer, a partner or an office
    -- A form of somebody with an open lead is merged into that lead: the follow-up goes there.
    select 'l:' || k.id, 'form', (array_agg(concat_ws(', ', app.capture_form_label(f.payload ->> 'form'), d.what) order by f.created_at desc))[1], max(f.created_at), max(f.created_at)
      from leads f join leads k on k.id = coalesce(f.merged_into, f.id)
      left join lateral (select concat_ws(', ', (select app.vehicle_name(v.vehicle_id) from vehicle_listings v where v.slug = x.data ->> 'car' limit 1),
                                'from ' || substring(x.data ->> 'from' from '^\d{4}-\d{2}-\d{2}$'), 'to ' || substring(x.data ->> 'to' from '^\d{4}-\d{2}-\d{2}$')) as what
                           from form_drafts x where x.id::text = f.payload ->> 'draft_id') d on true
     where app.form_not_sent(f) and k.status in ('new', 'contacted', 'qualified') and k.merged_into is null
       and f.created_at > greatest(app.chase_from(), p_now - interval '10 days')
       -- the form was sent after all (the phone number box is done when it is filled in)
       and not exists (select 1 from contact_captures c where c.id::text = f.payload ->> 'capture_id' and c.done_at is not null and c.form <> 'phone_gate')
       and (nullif(btrim(k.email), '') is null or app.marketing_inquiry_ok(lower(btrim(k.email)))) and not coalesce(app.staff_number(k.phone), false)
       and not exists (select 1 from users u join user_roles r on r.user_id = u.id where app.phone_e164(u.phone) = app.phone_e164(k.phone) and r.role::text <> 'renter')
       and not coalesce(app.marketing_hold_renter(k.email), false)   -- money owed: that talk comes first
     group by k.id
  ), who as$n$);
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$asked us nothing: no message (CASL). The game$o$, $n$asked us nothing: not a lead (the first is the group form, below). The game$n$);
-- who asked us nothing gets four messages in a month at most, whatever they type or look at again
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$or n.in_month >= 6 then$o$, $n$or n.in_month >= case when n.last_in is null and n.grp in ('visit', 'lead', 'form') then 4 else 6 end then$n$);
-- a new form is something they did: it starts the follow-ups again in whatever group they are, three hours later
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$v.visit_at, greatest(o.anchor, v.visit_at) as from_at,$o$, $n$v.visit_at, f.form_at, greatest(o.anchor, v.visit_at, f.form_at) as from_at,$n$);
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$then o.since end, v.visit_start) as round_at,$o$, $n$then o.since end, v.visit_start, f.form_at) as round_at,$n$);
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$where w.grp = 'visit' and w.convo = any (o.convos)) v
$o$, $n$where w.grp = 'visit' and w.convo = any (o.convos)) v
      cross join lateral (select max(w.anchor) as form_at from who w where w.grp = 'form' and w.convo = any (o.convos)) f
$n$);
-- one text is in the lead's conversation and in the phone's: it is one message
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$count(*) filter (where i.talks and i.at > p_now - interval '24 hours'$o$, $n$count(distinct i.at) filter (where i.talks and i.at > p_now - interval '24 hours'$n$);
-- an agent's second email without an answer is refused within 24 hours: with no phone to text, the next one is due after that
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$c.last_in + interval '1 hour', app.chase_from())$o$,
  $n$c.last_in + interval '1 hour', c.form_at + interval '3 hours', case when c.last_channel = 'email' and (c.mail_only or not c.has_phone) then c.last_out + interval '24 hours 5 minutes' end, app.chase_from())$n$);

select pg_temp.patch_fn('app.agent_chase(timestamptz)'::regprocedure, $o$if x.runs = 2 and app.chase_whatsapp$o$, $n$if x.runs = 2 and x.grp <> 'form' and app.chase_whatsapp$n$);
select pg_temp.patch_fn('app.agent_chase(timestamptz)'::regprocedure, $o$then 'Follow up a visit to our site' else$o$, $n$then 'Follow up a visit to our site' when 'form' then 'Follow up a form that was not sent' else$n$);
select pg_temp.patch_fn('app.agent_chase(timestamptz)'::regprocedure, $o$when 'visit' then 'Cars they looked at: ' else$o$, $n$when 'visit' then 'Cars they looked at: ' when 'form' then 'They typed in this form and did not send it: ' else$n$);
-- their email goes in the marketing hours: asked for only then, so that it never waits overnight and arrives after their answer
select pg_temp.patch_fn('app.agent_chase(timestamptz)'::regprocedure, $o$where c.state = 'due' order by$o$, $n$where c.state = 'due'
              and not (c.via = 'email' and c.grp in ('visit', 'form') and not exists (select 1 from app.settings() s where (p_now at time zone 'America/Toronto')::time >= s.notify_marketing_from
                                                                                         and (p_now at time zone 'America/Toronto')::time < s.notify_marketing_until - interval '1 hour')) order by$n$);
select pg_temp.patch_fn('app.chase_watch(timestamptz)'::regprocedure, $o$when 'visit' then 'site visits' else$o$, $n$when 'visit' then 'site visits' when 'form' then 'forms not sent' else$n$);

-- 6. The privacy policy says it. Same text as docs/source/website_terms_policies.md; a database without the site's texts is left alone.
update site_content_blocks
   set body = replace(replace(body, 'and so our team can follow up on your request; and for our marketing emails (section 11).', 'and so our team can follow up on your request by email or text; and for our marketing emails (section 11).'),
                      '**Who sends them.** 18122211 Canada Inc.', $t$**A form you did not send.** If you type your email address or mobile number into a booking request, the contact form or the sign-up form and do not send it, or tick the offers box when you give us your number, we may write to you a few times by email or text to ask if you still want a car. Every email has an unsubscribe link, and you can reply STOP to a text. Either one stops both.

**Who sends them.** 18122211 Canada Inc.$t$), updated_at = now()
 where block_key = 'legal.privacy' and body like '%**Who sends them.** 18122211 Canada Inc.%' and body not like '%**A form you did not send.**%';
update site_content_blocks set data = data || jsonb_build_object('last_updated', to_char(app.today(), 'FMMonth FMDD, YYYY')), updated_at = now()
 where block_key = 'legal.meta' and exists (select 1 from site_content_blocks where block_key = 'legal.privacy' and body like '%**A form you did not send.**%');

revoke all on function app.form_not_sent(leads), app.asked_us_nothing(text), app.carries_stop(uuid, text), app.text_with_stop(text), app.chase_rank(text) from public, anon, authenticated;
grant execute on function app.form_not_sent(leads), app.asked_us_nothing(text), app.carries_stop(uuid, text), app.text_with_stop(text), app.chase_rank(text) to service_role;
