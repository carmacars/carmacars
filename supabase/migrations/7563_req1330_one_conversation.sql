-- 7563 (REQ-1330, REQ-523, REQ-536): one conversation per person, and an answer to emails that belong to nobody yet.
-- Until now every email to a lead inbox made a new lead, the conversation of a lead (l:) showed that one email only, and the sweep
-- gave the agents each lead by itself, so one person got several answers that did not know of each other.
--   1. Who a conversation is with: app.person_email and app.person_phone (exact, normalised; never empty, a machine's, our own or a
--      staff member's), and app.lead_person: every lead of the same email or phone. A phone that leads with two different emails
--      share, or an email used with more than 3 phones, joins nothing: one person's messages never show to another. A lead merged
--      into another has no line of its own: its words show in the lead it went to.
--   2. app.msg_items_raw for l:: every lead, email, text and call of that person, our replies by email and the site's own email
--      answers. An email that also made a lead shows once. What is tied to a renter, an owner or an insurer never shows in a lead.
--      The Messages list keeps one line per person: the newest lead. Sales does not open an unassigned lead whose email or phone
--      is on a lead of another salesperson.
--   3. e:<inbound email id>: the emails of a sender who is no renter, owner or lead, with our replies. message_thread reads it and
--      reply_message answers it by email, through the same email and checks as a lead's (app.lead_email_reply, 6441): no address or
--      phone in the words, the stop list, no second reply within a day before they write again. Never a dismissed sender, a bounce, a no-reply
--      address, a code, a newsletter or an insurer. The sweep takes emails from Dec 24 2026 on, never the older ones.
--   4. app.agent_waits, read by app.agent_sweep: one item per person (a live chat first, then the renter, the owner, the newest
--      lead, the unknown number, the email); the item names their other waiting conversations, so one answer covers all.
--   5. The sweep gives a To do to app.agent_todo_role (7562): booking requests to Sales, field work to the field agent. The limits of
--      7393 count for the agent that now has the type: a type the earlier agent could not finish gets a try with the new one, and
--      stops again after 5 runs without one done.
-- No applied migration is edited: live functions are patched or wrapped. SCHEMA_MARKER 7563.
set local check_function_bodies = off;
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7563: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. who
-- plpgsql, so their plans are kept: the Messages list asks for every lead
create function app.person_email(p text) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare m text := lower(btrim(p));
begin
  if m is null or length(m) > 200 or m !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' or m ~ '@([^@]*\.)?(carmacars\.ca|invalid)$' then return null; end if;
  -- the cheap test first: only an address that can be a machine's asks the full rule
  if m ~ '(reply|daemon|postmaster|bounce|notification|alert|verif|security|mailer)' and app.sender_is_automated(m, null) then return null; end if;
  if exists (select 1 from users u join user_roles r on r.user_id = u.id where lower(u.email) = m and r.role in ('admin', 'va', 'field')) then return null; end if;
  return m;
end $$;
-- the same rule as before, kept as plpgsql: one plan, not one parse a call (asked once or more for every lead)
create or replace function app.phone_e164(p text) returns text
language plpgsql immutable as $$
declare d text := regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g');
begin
  return case
    when d ~ '^[2-9][0-9]{9}$' then '+1' || d
    when d ~ '^1[2-9][0-9]{9}$' then '+' || d
    when btrim(coalesce(p, '')) like '+%' and length(d) between 8 and 15 then '+' || d
  end;
end $$;
create function app.person_phone(p text) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare n text;
begin
  if p is null then return null; end if;
  n := app.phone_e164(p);
  if n is null then return null; end if;
  -- our own numbers. Two columns by name: app.settings_now() builds a row of 1,080 columns, 0.24 ms a call, once or more per lead
  if exists (select 1 from (select p.company_phone, p.incident_line_phone from program_settings p
                             where p.effective_from <= (now() at time zone 'America/Toronto')::date order by p.effective_from desc limit 1) s,
                   lateral (values (s.company_phone), (s.incident_line_phone)) x(v)
              where right(regexp_replace(x.v, '\D', '', 'g'), 10) = right(n, 10))
     or exists (select 1 from site_settings s, lateral (values (s.phone), (s.whatsapp), (s.roadside_phone)) x(v)
              where right(regexp_replace(x.v, '\D', '', 'g'), 10) = right(n, 10))
     or exists (select 1 from phone_threads t where t.number = n and (t.match_kind = 'staff' or t.staff_user_id is not null or t.automated)) then return null; end if;
  return n;
end $$;
-- ids: the leads of the same person, newest first (always the lead itself); mail and tel: what may be joined on, null when shared
create function app.lead_person(p_lead uuid, out ids uuid[], out mail text, out tel text) returns record
language plpgsql stable security definer set search_path = public, app, pg_temp set plan_cache_mode = force_generic_plan as $$
declare
  l record;
  v_key text;
begin
  -- one read: the lead, and whether anyone shares its email or phone or was merged into it (most people wrote once)
  select x.email, x.phone,
         exists (select 1 from leads y where lower(y.email) = lower(x.email) and y.id <> x.id)
           or exists (select 1 from leads y where y.phone is not null and app.phone_key(y.phone) = app.phone_key(x.phone) and y.id <> x.id) as more,
         exists (select 1 from leads y where y.merged_into = x.id) as folded
    into l from leads x where x.id = p_lead;
  mail := app.person_email(l.email);
  tel := app.person_phone(l.phone);
  ids := array[p_lead];
  if l.more then
    v_key := app.phone_key(tel);
    if mail is not null and (select count(distinct app.phone_key(x.phone)) from leads x where lower(x.email) = mail) > 3 then mail := null; end if;
    if tel is not null and (select count(distinct lower(btrim(x.email))) from leads x where x.phone is not null and app.phone_key(x.phone) = v_key
                              and nullif(btrim(coalesce(x.email, '')), '') is not null) > 1 then tel := null; end if;
    ids := array(select x.id from leads x
                  where x.id = p_lead or (mail is not null and lower(x.email) = mail)
                     or (tel is not null and x.phone is not null and app.phone_key(x.phone) = v_key and app.phone_e164(x.phone) = tel)
                  order by x.created_at desc, x.id desc limit 100);
    if not p_lead = any (ids) then ids := ids || p_lead; end if;
  end if;
  -- a lead merged into one of these has no line of its own: its words show here
  if l.more or l.folded then
    ids := ids || array(with recursive m as (
        select x.id from leads x where x.merged_into = any (ids)
        union select x.id from leads x join m on x.merged_into = m.id)
      select m.id from m where m.id <> all (ids) limit 100);
  end if;
end $$;
-- the email and phone a conversation is with, for the sweep: e:<address>, t:<number>
create function app.convo_person(p_convo text) returns text[]
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  k text := split_part(p_convo, ':', 1);
  v_id uuid;
  m text; t text;
begin
  if p_convo !~ '^[rolpce]:[0-9a-f-]{36}$' then return '{}'; end if;
  v_id := split_part(p_convo, ':', 2)::uuid;
  case k
    when 'l' then   -- a lead that others were merged into is also their addresses, so their own email is not a second item
      return (select array_remove(array['e:' || x.mail, 't:' || x.tel]
                                  || array(select distinct 'e:' || app.person_email(d.email) from leads d where d.id = any (x.ids) and d.merged_into is not null), null)
                from app.lead_person(v_id) x);
    when 'r' then select app.person_email(x.email), app.person_phone(x.mobile) into m, t from renters x where x.id = v_id;
    when 'o' then select app.person_email(x.email), app.person_phone(x.phone) into m, t from owners x where x.id = v_id;
    when 'c' then select app.person_email(x.email), app.person_phone(x.phone) into m, t from chat_conversations x where x.id = v_id;
    when 'p' then select app.person_phone(x.number) into t from phone_threads x where x.id = v_id;
    when 'e' then select app.person_email(x.from_address) into m from inbound_emails x where x.id = v_id;
  end case;
  return array_remove(array['e:' || m, 't:' || t], null);
end $$;

-- the same person: the same email, or the same phone when they do not have two different emails (a couple may share a phone)
create function app.same_person(a text[], b text[]) returns boolean
language sql immutable as $$
  select a && b and (exists (select 1 from unnest(a) x where x like 'e:%' and x = any (b))
                     or not (exists (select 1 from unnest(a) x where x like 'e:%') and exists (select 1 from unnest(b) x where x like 'e:%')))
$$;

-- ================================================================ 2. the conversation of a lead is the person's
create index app_events_lead_reply_to_idx on app_events ((payload ->> 'to'), created_at) where code = 'sales_lead_reply';
select pg_temp.patch_fn('app.msg_items_raw(text, integer)'::regprocedure, $o$  v_id uuid := nullif(split_part(p_convo, ':', 2), '')::uuid;
begin
$o$, $n$  v_id uuid := nullif(split_part(p_convo, ':', 2), '')::uuid;
  v_ids uuid[];      -- 7563: a lead: every lead of the same person, their address, their unmatched phone conversation
  v_mail text;
  v_thread uuid;
begin
  if k in ('l', 'e') then
    -- a lead or an email with no lead: only the reads it can have (the list asks this for every lead)
    if k = 'l' then
      select x.ids, x.mail, (select t.id from phone_threads t where t.number = x.tel and t.renter_id is null and t.owner_id is null and t.staff_user_id is null
                                                                  and t.insurer_id is null and t.adjuster_id is null)
        into v_ids, v_mail, v_thread from app.lead_person(v_id) x;
    else
      select app.person_email(x.from_address) into v_mail from inbound_emails x where x.id = v_id;
    end if;
    return query
  select 't' || a.id::text, case when a.direction = 'in' then 'in' else 'out' end, case when a.kind = 'call' then 'call' else 'sms' end,
         case when a.kind = 'call' then case when a.missed then coalesce('Missed call. Voicemail: ' || a.voicemail_text, 'Missed call')
                                             else 'Call' || coalesce(', ' || (a.duration_seconds / 60) || ' min', '') || coalesce('. ' || app.call_summary_text(a), '') end
              else a.body end,
         null::text, a.started_at, null::text, a.sent_by, a.status, null::uuid,
         a.booking_id, case when a.direction = 'in' then null else a.sent_by end, null::uuid
    from phone_activity a
   where (a.lead_id = any (v_ids) or a.thread_id = v_thread) and a.renter_id is null and a.owner_id is null
     and not exists (select 1 from phone_threads t where t.id = a.thread_id and (t.insurer_id is not null or t.adjuster_id is not null))
  union all
  select 'f' || l.id::text, 'in', 'form', nullif(btrim(coalesce(l.message, '')), ''), 'Form: ' || l.kind, l.created_at, null, null::uuid, null, null::uuid, null::uuid, null::uuid, null
    from leads l where l.id = any (v_ids) and nullif(btrim(coalesce(l.message, '')), '') is not null
  union all
  -- the other emails from exactly that address (one that made a lead is already the form above); never one tied to a renter, an owner or an insurer
  select 'e' || e.id::text, 'in', 'email', e.body, e.subject, e.received_at, null::text, null::uuid, null::text, null::uuid, e.booking_id, null::uuid, null
    from inbound_emails e
   where lower(e.from_address) = v_mail and not e.automated and e.renter_id is null and e.owner_id is null and e.insurer_id is null and e.adjuster_id is null
     and not exists (select 1 from leads x where x.id = any (v_ids) and x.payload ->> 'message_id' = e.message_id)
  union all
  -- our replies by email to that address, and the site's own email answers
  select 's' || v.id::text, 'out', 'email', v.payload ->> 'answer', 'Re: ' || coalesce(v.payload ->> 'subject', 'your question'), v.created_at, null::text, (v.payload ->> 'by')::uuid,
         null::text, null::uuid, null::uuid, (v.payload ->> 'by')::uuid, null
    from app_events v where v.code = 'sales_lead_reply' and v.payload ->> 'to' = v_mail
  union all
  select 'a' || r.id::text, 'out', 'email', r.answer, null, r.created_at, 'Assistant', null::uuid, null::text, null::uuid, null::uuid, null::uuid, null
    from auto_replies r where r.channel = 'email' and r.sender = v_mail and r.status = 'sent' and nullif(btrim(coalesce(r.answer, '')), '') is not null
  union all
  select 'n' || n.id::text, 'note', 'note', n.body, null, n.created_at, null, n.author_id, null, null::uuid, null, n.author_id, null
    from msg_notes n where n.convo = p_convo
  order by 6 desc
  limit greatest(1, least(coalesce(p_n, 200), 500));
    return;
  end if;
$n$);

-- the Messages list: one line per person, the newest of their leads this reader may open (a pinned or handed over one stays)
select pg_temp.patch_fn('app.msg_list_rows(uuid, text)'::regprocedure, $o$  ), mine as (
    select k.k from keys k where app.msg_can_for(p_user, k.k, true, v_scope, v_admin, v_field)
  ), items as ($o$, $n$  ), may as materialized (
    select k.k from keys k where app.msg_can_for(p_user, k.k, true, v_scope, v_admin, v_field)
  ), twice as materialized (   -- 7563: only a lead with a newer one here of the same email or phone can be the older line of a person
    select z.k, z.id from (select m.k, l.id, l.email, l.phone, row_number() over (partition by lower(l.email) order by l.created_at desc, l.id desc) as n_mail,
                                    row_number() over (partition by app.phone_key(l.phone) order by l.created_at desc, l.id desc) as n_tel
                             from may m join leads l on 'l:' || l.id = m.k) z
     where (z.email is not null and z.n_mail > 1) or (app.phone_key(z.phone) is not null and z.n_tel > 1)
  ), lp as materialized (
    select t.k, t.id, u.id as other, u.n from twice t cross join lateral app.lead_person(t.id) x cross join lateral unnest(x.ids) with ordinality u(id, n)
  ), older as materialized (
    select a.k from lp a join lp self on self.k = a.k and self.other = self.id join may m on m.k = 'l:' || a.other where a.n < self.n
  ), mine as (
    select m.k from may m left join (select distinct a.k from older a) o on o.k = m.k
     where o.k is null
        or exists (select 1 from msg_state s where s.user_id = p_user and s.convo = m.k and s.pinned)
        or exists (select 1 from msg_assignments a where a.user_id = p_user and a.convo = m.k)
  ), items as ($n$);

-- a salesperson does not open an unassigned lead whose person another salesperson has: its conversation now holds that lead's words too
select pg_temp.patch_fn('app.msg_can_for(uuid, text, boolean, text, boolean, boolean)'::regprocedure, $o$(l.assigned_to is null and l.status not in ('closed', 'converted', 'spam'))));
$o$, $n$(l.assigned_to is null and l.status not in ('closed', 'converted', 'spam')
             and not exists (select 1 from leads o where lower(o.email) = lower(l.email) and o.id <> l.id and o.assigned_to is not null and o.assigned_to <> p_user)
             and not exists (select 1 from leads o where o.phone is not null and app.phone_key(o.phone) = app.phone_key(l.phone) and o.id <> l.id
                               and o.assigned_to is not null and o.assigned_to <> p_user))));
$n$);

-- staff text the number the person wrote from, also when that text sits on their other lead
select pg_temp.patch_fn('public.server_msg(uuid, text, jsonb)'::regprocedure, $o$(k = 'l' and a.lead_id = v_id)$o$,
  $n$(k = 'l' and (a.lead_id = v_id or (a.renter_id is null and a.owner_id is null and (a.lead_id in (select unnest(x.ids) from app.lead_person(v_id) x)
            or a.thread_id in (select t.id from app.lead_person(v_id) x join phone_threads t on t.number = x.tel and t.renter_id is null and t.owner_id is null
                                 and t.staff_user_id is null and t.insurer_id is null and t.adjuster_id is null)))))$n$);

-- a lead that last wrote by email is answered by email, also when they have a phone
create or replace function app.agent_reply_by(p_key text) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    when split_part(p_key, ':', 1) = 'l'
         and exists (select 1 from leads l where l.id::text = split_part(p_key, ':', 2) and nullif(btrim(coalesce(l.email, '')), '') is not null
                       and (app.phone_e164(l.phone) is null
                            or coalesce((select i.channel = 'email'
                                                -- a web form proves nobody's phone: when the conversation holds an address's other emails or leads, the answer goes to that address
                                                or (i.channel = 'form' and (exists (select 1 from inbound_emails e where lower(e.from_address) = lower(btrim(l.email)) and not e.automated)
                                                     or exists (select 1 from leads o where lower(o.email) = lower(l.email) and o.id <> l.id and app.phone_key(o.phone) is distinct from app.phone_key(l.phone)
                                                                  and nullif(btrim(coalesce(o.message, '')), '') is not null)))
                                                -- by email only when the last words came from the address the reply goes to
                                                or exists (select 1 from leads f where 'f' || f.id = i.id and f.source = 'email' and lower(f.email) = lower(btrim(l.email)))
                                           from app.msg_items_raw(p_key, 60) i where i.dir = 'in' order by i.at desc limit 1), false)))
      then 'email'
    else app.agent_reply_by_pre7333(p_key) end
$$;

-- ================================================================ 3. emails that belong to nobody yet
-- one email out, the same for a lead and for a sender with no lead: who wrote it is kept, and the same person is not answered twice
create function app.email_answer_send(p_by uuid, p_to text, p_name text, p_subject text, p_body text) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_to text := lower(btrim(p_to));
  v_id uuid := gen_random_uuid();
  v_last timestamptz;
begin
  perform pg_advisory_xact_lock(hashtext('email_answer:' || v_to));   -- one answer at a time to an address (a lead or an email): the second sees the first
  if app.email_suppressed(v_to, false) then raise exception 'This address is on the stop list: no email goes to it' using errcode = '23514'; end if;
  if exists (select 1 from app_events v where v.code = 'sales_lead_reply' and v.payload ->> 'to' = v_to and v.payload ->> 'answer' = p_body and v.created_at > now() - interval '24 hours') then
    raise exception 'This same reply was already sent to them today' using errcode = '23514';
  end if;
  if exists (select 1 from agent_roles r where r.user_id = p_by) then
    select max(v.created_at) into v_last from app_events v where v.code = 'sales_lead_reply' and v.payload ->> 'to' = v_to;
    if v_last > now() - interval '24 hours' and not exists (select 1 from inbound_emails e where lower(e.from_address) = v_to and not e.automated and e.received_at > v_last)
       and not exists (select 1 from leads l where lower(l.email) = v_to and l.created_at > v_last) then
      raise exception 'We already answered them in the last 24 hours and they have not written since. Do not send a second reply: hand back if a person must act.' using errcode = '23514';
    end if;
  end if;
  perform app.emit_event('sales_lead_reply', 'lead_reply', v_id,
    jsonb_build_object('to', v_to, 'first_name', coalesce(nullif(split_part(btrim(coalesce(p_name, '')), ' ', 1), ''), 'there'),
                       'subject', left(coalesce(nullif(btrim(p_subject), ''), 'your question'), 200), 'answer', p_body, 'by', p_by),
    'sales_lead_reply:' || v_id);
  return v_id;
end $$;
select pg_temp.patch_fn('app.lead_email_reply(uuid, jsonb)'::regprocedure, $o$  v_id := gen_random_uuid();
  perform app.emit_event('sales_lead_reply', 'lead_reply', v_id,
    jsonb_build_object('to', lower(btrim(l.email)), 'first_name', coalesce(nullif(split_part(btrim(coalesce(l.name, '')), ' ', 1), ''), 'there'),
                       'subject', left(coalesce(nullif(btrim(l.payload ->> 'subject'), ''), 'your question'), 200), 'answer', v_body),
    'sales_lead_reply:' || v_id);
$o$, $n$  v_id := app.email_answer_send(p_by, l.email, l.name, l.payload ->> 'subject', v_body);   -- 7563
$n$);

-- why an email may not be answered, or null
create function app.email_no_answer(p_id uuid) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  e inbound_emails;
  v_mail text;
  v_top text;
begin
  select * into e from inbound_emails where id = p_id;
  if e.id is null then return 'That email is no longer kept'; end if;
  if e.automated then return 'This email is automatic: it gets no answer'; end if;
  if e.insurer_id is not null or e.adjuster_id is not null then return 'This is an insurer: a person answers it'; end if;
  if e.renter_id is not null then return 'This email is a renter''s: use convo r:' || e.renter_id; end if;
  if e.owner_id is not null then return 'This email is an owner''s: use convo o:' || e.owner_id; end if;
  v_mail := app.person_email(e.from_address);
  if v_mail is null or app.contact_confirm_internal(v_mail, null) then return 'A no-reply address or one of ours: it gets no answer'; end if;
  if split_part(v_mail, '@', 2) ~ '(^|\.)(gc\.ca|ontario\.ca|google\.com|googlemail\.com|interac\.ca|turo\.com|airwallex\.com|quo\.com|openphone\.com)$'
     or v_mail ~ '^(affiliates?|newsletters?|news|marketing|updates|digest|mailer)@' then return 'Not a customer: it gets no answer'; end if;
  if exists (select 1 from comms_reviewed c join inbound_emails x on x.id = c.item_id where c.kind = 'email' and lower(x.from_address) = v_mail)
     or exists (select 1 from leads l where lower(l.email) = v_mail and (l.status = 'spam' or l.do_not_contact_at is not null)) then
    return 'Marked not a customer, spam or do not contact: it gets no answer';
  end if;
  if app.email_suppressed(v_mail, false) then return 'This address is on the stop list'; end if;
  -- the new words only: a customer's reply quotes our own email with its unsubscribe line
  v_top := regexp_replace(coalesce(e.body, ''), E'\n(>|On [^\n]{0,160}wrote:|-{2,} ?(Original|Forwarded) ).*$', '');
  if coalesce(e.subject, '') ~* '(undeliver|delivery status notification|delivery (has )?failed|failure notice|returned mail|out of (the )?office|automatic reply|auto-?reply|newsletter|your carmacars interview)'
     or v_top ~* '\m(unsubscribe|view (this email )?in (your )?browser|email preferences)\M' or app.sender_is_automated(null, concat_ws(' ', e.subject, v_top)) then
    return 'A bounce, a code or a newsletter: it gets no answer';
  end if;
  return null;
end $$;
-- the senders with no renter, owner or open lead who wait for an answer: the newest email of each, and since when.
-- Only emails since the day this shipped: an older one may have been answered outside the site
create function app.email_waits(p_now timestamptz) returns table (id uuid, name text, waiting timestamptz)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select n.id, coalesce(nullif(btrim(n.from_name), ''), 'Unknown sender'), s.first_in_after
    from (select distinct on (lower(e.from_address)) e.id, e.from_name, lower(e.from_address) as mail
            from inbound_emails e
           where e.received_at > greatest(p_now - interval '14 days', timestamptz '2026-12-24 00:00 America/Toronto') and not e.automated and e.renter_id is null and e.owner_id is null
           order by lower(e.from_address), e.received_at desc) n
    cross join lateral app.msg_summary('e:' || n.id, null) s
   where s.first_in_after is not null
     and not exists (select 1 from leads l where lower(l.email) = n.mail and l.merged_into is null and l.status not in ('closed', 'converted', 'spam') and l.created_at > p_now - interval '30 days')
     and app.email_no_answer(n.id) is null
$$;

alter function app.api_msg_thread(uuid, jsonb) rename to api_msg_thread_pre7563;
create function app.api_msg_thread(p_by uuid, a jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_key text := lower(btrim(coalesce(a ->> 'convo', '')));
  v_id uuid;
  v_why text;
  t jsonb;
  p record;
begin
  if v_key !~ '^e:[0-9a-f-]{36}$' then
    t := app.api_msg_thread_pre7563(p_by, a);
    -- a lead who is also a renter: where their booking conversation is
    if t ->> 'convo' like 'l:%' and app.user_is_admin(p_by) then
      select * into p from app.lead_person(split_part(t ->> 'convo', ':', 2)::uuid);
      t := t || jsonb_build_object('same_person', (select coalesce(jsonb_agg('r:' || r.id), '[]'::jsonb) from renters r
             where r.merged_into is null and p.mail is not null and lower(btrim(coalesce(r.email, ''))) = p.mail));
    end if;
    return t;
  end if;
  if not app.user_is_admin(p_by) then raise exception 'This conversation is not yours to open' using errcode = '42501'; end if;
  v_id := split_part(v_key, ':', 2)::uuid;
  if not exists (select 1 from inbound_emails e where e.id = v_id) then raise exception 'That email is no longer kept' using errcode = 'P0002'; end if;
  v_why := app.email_no_answer(v_id);
  return jsonb_build_object('convo', v_key, 'channel', 'email', 'reply_by', case when v_why is null then 'email' end, 'no_reply', v_why,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('dir', i.dir, 'channel', i.channel, 'at', i.at, 'by', i.by, 'subject', i.subject,
                'body', left(i.body, 2000), 'booking', i.booking) order by i.at), '[]'::jsonb) from app.msg_items(v_key, 80) i));
end $$;

alter function app.api_msg_reply(uuid, jsonb) rename to api_msg_reply_pre7563;
create function app.api_msg_reply(p_by uuid, a jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_key text := lower(btrim(coalesce(a ->> 'convo', '')));
  v_body text := btrim(coalesce(a ->> 'body', ''));
  v_why text;
  e inbound_emails;
begin
  if v_key !~ '^e:[0-9a-f-]{36}$' then return app.api_msg_reply_pre7563(p_by, a); end if;
  if not app.user_is_admin(p_by) then raise exception 'This conversation is not yours to open' using errcode = '42501'; end if;
  if lower(coalesce(nullif(btrim(a ->> 'by'), ''), 'auto')) not in ('auto', 'email') then raise exception 'An email is answered by email' using errcode = '22023'; end if;
  if length(v_body) < 2 then raise exception 'Write the reply first' using errcode = '22023'; end if;
  if length(v_body) > 1600 then raise exception 'Keep a reply under 1,600 characters' using errcode = '22023'; end if;
  if app.staff_message_problem(v_body) is not null then raise exception '%', app.staff_message_problem(v_body) using errcode = '23514'; end if;
  -- REQ-613, and here not our own either: they answer by replying to the email
  if cardinality(app.contact_leaks(v_body)) > 0 or v_body ~* '[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z]' or v_body ~ '\(?[2-9][0-9]{2}\)?[ .-]?[2-9][0-9]{2}[ .-]?[0-9]{4}(?![0-9])' then
    raise exception 'Take the phone number or email address out of the reply. They answer by replying to the email.' using errcode = '23514';
  end if;
  select * into e from inbound_emails where id = split_part(v_key, ':', 2)::uuid;
  v_why := app.email_no_answer(split_part(v_key, ':', 2)::uuid);
  if v_why is not null then raise exception '%', v_why using errcode = '23514'; end if;
  perform app.email_answer_send(p_by, e.from_address, e.from_name, regexp_replace(coalesce(e.subject, ''), '^\s*((re|fwd?)\s*:\s*)+', '', 'i'), v_body);
  return jsonb_build_object('convo', v_key, 'by', 'email', 'body', v_body, 'sent', true);
end $$;

-- ================================================================ 4. the sweep: one item per person
create function app.agent_waits(p_viewer uuid, p_now timestamptz) returns table (convo text, kind text, title text, ref text, waiting timestamptz, said text, also text)
language plpgsql stable security definer set search_path = public, app, pg_temp set jit to 'off' as $$
#variable_conflict use_column
begin
  return query
  with every as materialized (
    select l.convo, l.kind, l.title, l.ref, l.waiting_since as waiting from (
        select x.convo, x.kind, x.title, x.ref, s.first_in_after as waiting_since
          from app.msg_list_rows(p_viewer) x cross join lateral app.msg_summary(x.convo, null) s
         where x.kind in ('r', 'o', 'l', 'p', 'c')) l
     where l.waiting_since > p_now - interval '14 days'
       -- a closed chat counts only when the reply can reach the visitor (the same test as app.api_msg_reply)
       and (l.kind <> 'c' or exists (select 1 from chat_conversations c where c.id = split_part(l.convo, ':', 2)::uuid
                                      and (c.status <> 'closed' or c.phone is not null or c.email is not null)))
    union all
    select 'e:' || m.id, 'e', m.name, null, m.waiting from app.email_waits(p_now) m
  ), w as materialized (
    select v.*, app.convo_person(v.convo) as who, position(v.kind in 'crolpe') as rank, i.body as said, i.at as last_in
      from every v left join lateral (select q.body, q.at from app.msg_items_raw(v.convo, 60) q where q.dir = 'in' order by q.at desc limit 1) i on true
  ), runs as materialized (
    select split_part(e.source_ref, '@', 1) as convo, e.source_ref, e.status, e.created_at, e.finished_at from agent_escalations e
     where e.source = 'inbox' and e.created_at > p_now - interval '14 days' and e.source_ref like '%@%'
       and not app.agent_paused_unread(e.role, e.status, e.outcome, e.finished_at)   -- 7423
  ), ran as materialized (
    select c.convo, app.convo_person(c.convo) as who from (select distinct r.convo from runs r) c
  ), free as materialized (
    select w.* from w
     where w.waiting < p_now - interval '10 minutes'
       -- queued before (any outcome) for this wait, or still open for this conversation
       and not exists (select 1 from runs r where r.convo = w.convo
                         and (r.source_ref = w.convo || '@' || floor(extract(epoch from w.waiting))::bigint
                              or r.status in ('queued', 'running')
                              -- a run that covers their last words covers a wait that only looks older because leads were joined
                              or (w.kind in ('l', 'e') and (r.created_at >= w.last_in or (r.status = 'handed_back' and r.finished_at >= w.last_in and w.waiting <= r.created_at)))
                              -- 7393 (REQ-1276): handed back in the last 12 hours, a person owns it (7423: not a chat, a lead or an email)
                              or (r.status = 'handed_back' and r.finished_at > p_now - interval '12 hours' and w.kind not in ('c', 'l', 'e'))))
       -- the same person in another conversation: an item is open, or one was made after they last wrote (it named this conversation too)
       and not exists (select 1 from ran n join runs r on r.convo = n.convo
                        where n.convo <> w.convo and n.who && w.who and app.same_person(n.who, w.who) and (left(n.convo, 1) <> w.kind or w.kind = 'l')
                          and (r.status in ('queued', 'running') or (r.created_at >= w.last_in and r.status not in ('failed', 'cancelled'))
                               or (r.status = 'handed_back' and r.finished_at >= w.last_in and w.waiting <= r.created_at)))
       -- 7423: a chat, lead or email that writes again runs again, until 4 runs in 24 hours; then its person has it for 12 hours (counted for the person)
       and (w.kind not in ('c', 'l', 'e')
            or (select count(*) < 4 or bool_and(r.status <> 'handed_back' or r.finished_at <= p_now - interval '12 hours')
                  from ran n join runs r on r.convo = n.convo
                 where (n.convo = w.convo or (n.who && w.who and app.same_person(n.who, w.who) and left(n.convo, 1) = w.kind)) and r.finished_at > p_now - interval '24 hours'))
  )
  select f.convo, f.kind, f.title, f.ref, f.waiting, f.said,
         (select string_agg(o.convo, ', ' order by o.rank) from w o where o.convo <> f.convo and o.who && f.who and app.same_person(o.who, f.who) and o.kind <> f.kind)
    from free f
   where not exists (select 1 from free g where g.who && f.who and app.same_person(g.who, f.who) and g.rank < f.rank
                       -- a lead waits for the other item only when an agent that takes that item is on
                       and (g.kind = 'l' or f.kind <> 'l' or app.agent_role_for(coalesce(g.said, '')) = 'sales'
                            or exists (select 1 from agent_roles c where c.role = 'cs' and c.enabled and c.user_id is not null)))
   order by f.waiting
   limit 80;
end $$;

select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $o$    select l.convo, l.kind, l.title, l.ref, s.first_in_after as waiting,
           (select i.body from app.msg_items(l.convo, 60) i where i.dir = 'in' order by i.at desc limit 1) as said
      from app.msg_list_rows(v_viewer) l
      cross join lateral app.msg_summary(l.convo, null) s
     where l.kind in ('r', 'o', 'l', 'p', 'c')
       and s.first_in_after is not null
       and s.first_in_after < p_now - interval '10 minutes'
       and s.first_in_after > p_now - interval '14 days'
       -- a closed chat counts only when the reply can reach the visitor (the same test as app.api_msg_reply)
       and (l.kind <> 'c' or exists (select 1 from chat_conversations c where c.id = split_part(l.convo, ':', 2)::uuid
                                      and (c.status <> 'closed' or c.phone is not null or c.email is not null)))
       -- queued before (any outcome) for this wait, or still open for this conversation: skipped before the limit,
       -- so handed-back conversations never crowd out newer ones
       and not exists (select 1 from agent_escalations e where e.source = 'inbox'
                         and not app.agent_paused_unread(e.role, e.status, e.outcome, e.finished_at)   -- 7423
                         and (e.source_ref = l.convo || '@' || floor(extract(epoch from s.first_in_after))::bigint
                              or (e.source_ref like l.convo || '@%' and e.status in ('queued', 'running'))
                              -- 7393 (REQ-1276): handed back in the last 12 hours, a person owns it
                              or (e.source_ref like l.convo || '@%' and e.status = 'handed_back' and e.finished_at > p_now - interval '12 hours'
                                  and (l.kind not in ('c', 'l')   -- 7423
                                       or (select count(*) from agent_escalations h where h.source = 'inbox' and h.source_ref like l.convo || '@%'
                                             and h.finished_at > p_now - interval '24 hours') >= 4))))
     order by s.first_in_after
     limit 80
$o$,
  $n$    select a.* from app.agent_waits(v_viewer, p_now) a   -- 7563: one item per person
$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$    v_role := case when x.kind = 'l' or app.agent_role_for$o$, $n$    v_role := case when x.kind = 'e' then 'cs' when x.kind = 'l' or app.agent_role_for$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $o$when 'p' then 'Unknown number' else$o$, $n$when 'p' then 'Unknown number' when 'e' then 'Email from' else$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$left(coalesce(x.said, '(a call or a file)'), 600), x.convo, x.convo), 4000),$o$,
  $n$left(coalesce(x.said, '(a call or a file)'), 600), x.convo, x.convo)
           || coalesce(E'\nThe same person also waits in ' || x.also || '. Read those too, then send one answer that covers everything.', ''), 4000),$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$left(coalesce(x.said, ''), 600), x.convo, x.convo), 4000), null, 2);$o$,
  $n$left(coalesce(x.said, ''), 600), x.convo, x.convo)
                    || coalesce(E'\nThe same person also waits in ' || x.also || '. Read those too, then send one answer that covers everything.', ''), 4000), null, 2);$n$);

-- ================================================================ 5. To dos: the agent that can finish them (7562)
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $o$t.due_at, t.priority, b.booking_number
      from tasks t left join bookings b on b.id = t.booking_id
$o$, $n$t.due_at, t.priority, b.booking_number, tr.to_role
      from tasks t left join bookings b on b.id = t.booking_id
      cross join lateral (select app.agent_todo_role(t.task_type, t.queue) as to_role) tr   -- 7563
$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $o$where e.source = 'todo' and e.source_ref = t.id::text
$o$, $n$where e.source = 'todo' and e.source_ref = t.id::text
                         and (e.role = tr.to_role or e.status in ('queued', 'running'))   -- 7563: a To do that changed agents gets one run there
$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $o$where e2.source = 'todo' and$o$, $n$where e2.source = 'todo' and e2.role = tr.to_role and$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $o$e3.role = t.queue$o$, $n$e3.role = tr.to_role$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $o$where r.role = t.queue and$o$, $n$where r.role = tr.to_role and$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $o$v_role := case x.queue when 'admin' then 'admin' else x.queue end;$o$, $n$v_role := x.to_role;$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $o$x.id::text, x.queue), 4000),$o$,
  $n$x.id::text, x.queue)
           || case when v_role = 'field' then app.agent_shift_lines(p_now) else '' end, 4000),$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $o$'Hand back only what needs a person, as one list in your summary.', null, 4);$o$,
  $n$'Hand back only what needs a person, as one list in your summary.' || case when x.role = 'field' then app.agent_shift_lines(p_now) else '' end, null, 4);$n$);

revoke all on function app.person_email(text), app.person_phone(text), app.lead_person(uuid), app.convo_person(text), app.same_person(text[], text[]), app.agent_reply_by(text),
  app.email_answer_send(uuid, text, text, text, text), app.email_no_answer(uuid), app.email_waits(timestamptz), app.api_msg_thread(uuid, jsonb), app.api_msg_thread_pre7563(uuid, jsonb),
  app.api_msg_reply(uuid, jsonb), app.api_msg_reply_pre7563(uuid, jsonb), app.agent_waits(uuid, timestamptz) from public, anon, authenticated;
grant execute on function app.person_email(text), app.person_phone(text), app.lead_person(uuid), app.convo_person(text), app.same_person(text[], text[]), app.agent_reply_by(text),
  app.email_answer_send(uuid, text, text, text, text), app.email_no_answer(uuid), app.email_waits(timestamptz), app.api_msg_thread(uuid, jsonb), app.api_msg_thread_pre7563(uuid, jsonb),
  app.api_msg_reply(uuid, jsonb), app.api_msg_reply_pre7563(uuid, jsonb), app.agent_waits(uuid, timestamptz) to service_role;

-- GUIDES 7563 START (generated by supabase/seed/gen-guides.mjs from docs/guides/content; do not edit by hand)
select app.guide_release_section('admin', 'role-agents', 'chapter', 'partner-sign-ups-from-the-website', 'Agents are the person after the code and the assistant. Every 5 minutes they pick up customer and owner messages nobody answered, open To dos nobody took, chat escalations and jobs you send them, and once a day each does a round of its role. They answer in the same chat, text or portal message. They are off until you switch them on.

1. Open **Site health** > **Agent desk**. The cards are **Tell an agent**, **The agents**, **WhatsApp with the owners** and **Agent desk**.
2. In **Tell an agent** type what to do in your own words, for example the booking to enter. **Pick for me** sends it to the agent whose role the words name. Press **Speak instead of typing** to say it. You can also WhatsApp the same words from your own number to the CarmaCars WhatsApp number once WhatsApp is connected. Press **Send**.
3. Each agent shows On or Off. Choose its **Agent account (an Admin account with its own API key)**, add **Extra instructions for this agent** and set **Runs an hour at most**.
4. Tick **Switched on** and press **Save**. The box stays disabled until the agent has passed its academy: the quiz of its role''s path, up to 3 tries a section.
5. In **WhatsApp with the owners** fill in each owner''s **Name** and **WhatsApp number** and press **Add**. Agents send them what they need a person for and a summary at 8 pm. Answer on WhatsApp starting with the AG number, or send a new job in your own words.
6. On the **Agent desk** card press **Needs a person**, **Failed**, **Working**, **Waiting** or **Done** to filter. Each request links the bookings it names. Open **What the agent did**, then press **Cancel**, **Try again** or **Undo its changes** as needed.

> Watch out: Money, settings, staff and accepting an offer are in no agent''s role. Each agent runs on its own Admin account and key, so keep the key private.
', 'Agent desk', 'Tell an agent what to do, switch agents on, add owners for WhatsApp and read what each did.',
  'Agents are the person after the code and the assistant. Every 5 minutes they pick up customer and owner messages nobody answered, open To dos nobody took, chat escalations and jobs you send them, and once a day each does a round of its role. They answer in the same chat, text, email or portal message. One person is one conversation: every lead, email and text of the same email or phone, with our answers. They are off until you switch them on.

1. Open **Site health** > **Agent desk**. The cards are **Tell an agent**, **The agents**, **WhatsApp with the owners** and **Agent desk**.
2. In **Tell an agent** type what to do in your own words, for example the booking to enter. **Pick for me** sends it to the agent whose role the words name. Press **Speak instead of typing** to say it. You can also WhatsApp the same words from your own number to the CarmaCars WhatsApp number once WhatsApp is connected. Press **Send**.
3. Each agent shows On or Off. There is one for each kind of staff work; **Field dispatch** works for field staff: it gives field jobs to a person on shift, schedules details and closes field To dos that are done. It never records a pickup or a return. Choose its **Agent account (an Admin account with its own API key)**, add **Extra instructions for this agent** and set **Runs an hour at most**.
4. Tick **Switched on** and press **Save**. The box stays disabled until the agent has passed its academy: the quiz of its role''s path, up to 3 tries a section.
5. In **WhatsApp with the owners** fill in each owner''s **Name** and **WhatsApp number** and press **Add**. Agents send them what they need a person for and a summary at 8 pm. Answer on WhatsApp starting with the AG number, or send a new job in your own words.
6. On the **Agent desk** card press **Needs a person**, **Failed**, **Working**, **Waiting** or **Done** to filter. Each request links the bookings it names. Open **What the agent did**, then press **Cancel**, **Try again** or **Undo its changes** as needed.

> Watch out: Money, settings, staff and accepting an offer are in no agent''s role. Each agent runs on its own Admin account and key, so keep the key private.
',
  '<p class="gd-p">Agents are the person after the code and the assistant. Every 5 minutes they pick up customer and owner messages nobody answered, open To dos nobody took, chat escalations and jobs you send them, and once a day each does a round of its role. They answer in the same chat, text, email or portal message. One person is one conversation: every lead, email and text of the same email or phone, with our answers. They are off until you switch them on.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Site health</b> &gt; <b class="gd-ui">Agent desk</b>. The cards are <b class="gd-ui">Tell an agent</b>, <b class="gd-ui">The agents</b>, <b class="gd-ui">WhatsApp with the owners</b> and <b class="gd-ui">Agent desk</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">In <b class="gd-ui">Tell an agent</b> type what to do in your own words, for example the booking to enter. <b class="gd-ui">Pick for me</b> sends it to the agent whose role the words name. Press <b class="gd-ui">Speak instead of typing</b> to say it. You can also WhatsApp the same words from your own number to the CarmaCars WhatsApp number once WhatsApp is connected. Press <b class="gd-ui">Send</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Each agent shows On or Off. There is one for each kind of staff work; <b class="gd-ui">Field dispatch</b> works for field staff: it gives field jobs to a person on shift, schedules details and closes field To dos that are done. It never records a pickup or a return. Choose its <b class="gd-ui">Agent account (an Admin account with its own API key)</b>, add <b class="gd-ui">Extra instructions for this agent</b> and set <b class="gd-ui">Runs an hour at most</b>.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Tick <b class="gd-ui">Switched on</b> and press <b class="gd-ui">Save</b>. The box stays disabled until the agent has passed its academy: the quiz of its role&#39;s path, up to 3 tries a section.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">In <b class="gd-ui">WhatsApp with the owners</b> fill in each owner&#39;s <b class="gd-ui">Name</b> and <b class="gd-ui">WhatsApp number</b> and press <b class="gd-ui">Add</b>. Agents send them what they need a person for and a summary at 8 pm. Answer on WhatsApp starting with the AG number, or send a new job in your own words.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">On the <b class="gd-ui">Agent desk</b> card press <b class="gd-ui">Needs a person</b>, <b class="gd-ui">Failed</b>, <b class="gd-ui">Working</b>, <b class="gd-ui">Waiting</b> or <b class="gd-ui">Done</b> to filter. Each request links the bookings it names. Open <b class="gd-ui">What the agent did</b>, then press <b class="gd-ui">Cancel</b>, <b class="gd-ui">Try again</b> or <b class="gd-ui">Undo its changes</b> as needed.</div></li></ol></div><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>Money, settings, staff and accepting an offer are in no agent&#39;s role. Each agent runs on its own Admin account and key, so keep the key private.</div></aside>');
select app.guide_release_section('va', 'ask-an-agent', 'chapter', 'partner-sign-ups-from-the-website', 'An agent is a Claude account that works one function for you: it reads, prepares and answers, and hands anything it may not do back to a person.

4. Open **To do** > **Ask an agent**.
5. Type **What should the agent do** with the details (booking number, name, what you already tried). Leave **Agent** on **Pick for me**, or choose one.
6. Press **Send**. It shows under **Your requests** as Waiting, Working, Done, Needs a person, Failed or Cancelled.
7. When it answers you get the notice "An agent answered: ...".

> Watch out: An agent never moves money, changes settings or staff, or accepts an offer. If it needs one of those it hands the job back to a person.
', 'Ask an agent', 'Send a job to an agent and read its answer.',
  'An agent is a Claude account that works one function for you: it reads, prepares and answers, and hands anything it may not do back to a person.

4. Open **To do** > **Ask an agent**.
5. Type **What should the agent do** with the details (booking number, name, what you already tried). Leave **Agent** on **Pick for me**, or choose one (**Field dispatch** for a field job or a detail).
6. Press **Send**. It shows under **Your requests** as Waiting, Working, Done, Needs a person, Failed or Cancelled.
7. When it answers you get the notice "An agent answered: ...".

> Watch out: An agent never moves money, changes settings or staff, or accepts an offer. If it needs one of those it hands the job back to a person.
',
  '<p class="gd-p">An agent is a Claude account that works one function for you: it reads, prepares and answers, and hands anything it may not do back to a person.</p><div class="gd-stepblock"><ol class="gd-ol" start="4"><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Open <b class="gd-ui">To do</b> &gt; <b class="gd-ui">Ask an agent</b>.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Type <b class="gd-ui">What should the agent do</b> with the details (booking number, name, what you already tried). Leave <b class="gd-ui">Agent</b> on <b class="gd-ui">Pick for me</b>, or choose one (<b class="gd-ui">Field dispatch</b> for a field job or a detail).</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Press <b class="gd-ui">Send</b>. It shows under <b class="gd-ui">Your requests</b> as Waiting, Working, Done, Needs a person, Failed or Cancelled.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">When it answers you get the notice &quot;An agent answered: ...&quot;.</div></li></ol></div><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>An agent never moves money, changes settings or staff, or accepts an offer. If it needs one of those it hands the job back to a person.</div></aside>');
-- GUIDES 7563 END
