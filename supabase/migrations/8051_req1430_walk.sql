-- REQ-1430, REQ-128: what the walk of one booking found in the database.
-- 1. The renter's "Tolls and tickets checked" tick came on when Finance signed the deposit review, while the
--    ticket search (REQ-1446) still held the deposit. It now needs both.
-- 2. The offer email of a renter who never confirmed their address sent them to a sign-in wall (they have no
--    password). app.send_offer already makes the sign-in link (long rentals, item 21), but the email dropped
--    it: the payload held it only as "_url". The button's address is now a variable of the email.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '% does not hold once: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('public.server_renter_after_trip(uuid,uuid)',
  $o$'tolls_checked', (select r.finance_done_at is not null from deposit_reviews r where r.booking_id = b.id)),$o$,
  $n$'tolls_checked', (select r.finance_done_at is not null and app.tickets_clear(b.id) from deposit_reviews r where r.booking_id = b.id)),$n$);

select pg_temp.patch_fn('app.notification_payload_pre0154(text,app_events,jsonb)',
  $o$  return x;$o$,
  $n$  if p_code = 'renter_offer_ready' then
    x := coalesce(x, '{}'::jsonb) || jsonb_build_object('offer_url', coalesce(nullif(x ->> '_url', ''),
           (app.settings()).notify_base_url || '/account/bookings/' || (x ->> 'booking_number') || '/offer'));
  end if;
  return x;$n$);

update notification_catalogue set variables = variables || '[{"name": "offer_url", "type": "url"}]'::jsonb
 where code = 'renter_offer_ready' and not variables @> '[{"name": "offer_url"}]'::jsonb;

-- an offer email written before this has no value: the new template reads it, also when it is sent again
update notification_outbox set payload = payload || jsonb_build_object('offer_url',
         (app.settings()).notify_base_url || '/account/bookings/' || (payload ->> 'booking_number') || '/offer')
 where code = 'renter_offer_ready' and payload ? 'booking_number' and not payload ? 'offer_url';

-- 3. Only the renter accepts an offer (REQ-128), so nobody else may read the renter's sign-in link. The link was
--    written into the event, the waiting email, the in-app notice and the audit log, where an Admin reads them.
--    They now hold a reference ("/continue?t=ref-<hash>") that signs nobody in. The link itself is in a table no
--    browser role, portal page or connector reads, and goes into the email only when the sender claims it, and only
--    when the email is for that link's own person. messages.body keeps "(private link)" (app.redact_links).
create table app.continue_links (
  link_hash text primary key,
  token text not null,
  user_id uuid not null references users (id) on delete cascade,
  next text not null,
  created_at timestamptz not null default now()
);
create index continue_links_user_idx on app.continue_links (user_id);
alter table app.continue_links enable row level security;
revoke all on app.continue_links from public, anon, authenticated, service_role;
comment on table app.continue_links is '8051 (REQ-1430, REQ-128): the sign-in links of app.capture_new_link. Only the email sender''s claim reads the token; next says where an old link leads';

create function app.continue_links_open(p jsonb, p_user uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v text := p::text; l record;
begin
  if p is null or position('/continue?t=ref-' in v) = 0 then return p; end if;
  for l in select link_hash, token from app.continue_links where user_id = p_user loop
    v := replace(v, '/continue?t=ref-' || l.link_hash, '/continue?t=' || l.token);
  end loop;
  return v::jsonb;
end $$;
comment on function app.continue_links_open(jsonb, uuid) is '8051: an email''s values with the person''s own sign-in link in place of its reference. For the sender only';

-- The other links that open an account or a saved form by themselves: a set-password or one-time sign-in link
-- (/auth/callback), a saved application, an invitation to apply, a partner's new email. Any event or email that holds
-- one gets "/link-expired?ref=<id>" instead; the address is kept here. Pay, sign, meeting and hiring links stay.
create table app.secret_links (
  id uuid primary key default gen_random_uuid(),
  url text not null,    -- the link; for a signing code, its digits
  event_id bigint,      -- the event that carries it; null for an email written without one
  code text not null,
  to_address text,      -- the person it is for: the first address outside our staff the email goes to
  created_at timestamptz not null default now()
);
create index secret_links_event_idx on app.secret_links (event_id);
create index secret_links_created_idx on app.secret_links (created_at);
alter table app.secret_links enable row level security;
revoke all on app.secret_links from public, anon, authenticated, service_role;
comment on table app.secret_links is '8051 (REQ-1430, REQ-128): links that sign a person in or open their saved form, and signing codes. Only the senders'' claims read them';

create function app.secret_link_re() returns text language sql immutable as $$
  select 'https?://[A-Za-z0-9.:-]+(?:/auth/callback[?]|/list-your-car/apply/resume[?]t=|/list-your-car/apply[?]invite=|/api/partner-email-confirm[?]t=)[A-Za-z0-9_.~%/?&=+:,-]*[A-Za-z0-9_~%/=-]' $$;

create function app.secret_code_mark(p_id uuid) returns text language sql immutable as $$ select '(hidden ' || left(p_id::text, 8) || ')' $$;

create function app.secret_links_keep(p jsonb, p_event bigint, p_code text, p_to text) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v text := p::text; u text; v_id uuid; v_digits boolean := coalesce(p_code like '%signing\_code' and p ->> 'code' ~ '^[0-9]{4,8}$', false);
begin
  if p is null or not v_digits and v !~ app.secret_link_re() then return p; end if;
  delete from app.secret_links where created_at < now() - case when code like '%signing\_code' then interval '1 day' else interval '90 days' end;
  if v_digits then   -- a signing code: the row keeps a mark of its own, so two codes are never taken for the same message
    select id into v_id from app.secret_links where url = p ->> 'code' and event_id = p_event;
    if v_id is null then insert into app.secret_links (url, event_id, code, to_address) values (p ->> 'code', p_event, p_code, lower(btrim(p_to))) returning id into v_id; end if;
    v := (p || jsonb_build_object('code', app.secret_code_mark(v_id)))::text;
  end if;
  for u in select distinct m[1] from regexp_matches(v, '(' || app.secret_link_re() || ')', 'g') m order by 1 desc loop   -- a longer address before its own beginning
    select id into v_id from app.secret_links where url = u and event_id = p_event;
    if v_id is null then insert into app.secret_links (url, event_id, code, to_address) values (u, p_event, p_code, lower(btrim(p_to))) returning id into v_id; end if;
    v := replace(v, u, rtrim(coalesce((app.settings()).notify_base_url, 'https://carmacars.ca'), '/') || '/link-expired?ref=' || v_id);
  end loop;
  return v::jsonb;
end $$;

create function app.secret_links_trg() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if tg_table_name = 'app_events' then new.payload := app.secret_links_keep(new.payload, new.id, new.code, null); return new; end if;
  new.payload := app.secret_links_keep(new.payload, new.event_id, new.code, new.to_address);
  if new.event_id is not null and new.audience not like 'staff%' and nullif(btrim(new.to_address), '') is not null and new.payload::text ~ '/link-expired[?]ref=|[(]hidden [0-9a-f]{8}[)]' then
    update app.secret_links set to_address = lower(btrim(new.to_address)) where event_id = new.event_id and to_address is null;
  end if;
  return new;
end $$;
-- (its two triggers are made last, below: making one holds off writers, and the updates of old rows take longer)

-- what the sender gets: the links and the signing code of this email's own event and address (a resend is a copy with both the same)
create function app.outbox_text_open(p_text text, o notification_outbox) returns text
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare t text := p_text; l record;
begin
  if t is null or t !~ '/link-expired[?]ref=|[(]hidden [0-9a-f]{8}[)]' then return t; end if;
  for l in select x.id, x.url, x.code like '%signing\_code' as digits from app.secret_links x
            where x.event_id is not distinct from o.event_id and (x.event_id is not null or x.code = o.code) and x.to_address = lower(btrim(o.to_address)) loop
    t := case when l.digits then replace(t, app.secret_code_mark(l.id), l.url)
              else regexp_replace(t, 'https?://[A-Za-z0-9.:-]+/link-expired[?]ref=' || l.id, replace(l.url, '\', '\\'), 'g') end;
  end loop;
  return t;
end $$;
create function app.outbox_links_open(p jsonb, o notification_outbox) returns jsonb
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select app.outbox_text_open(app.continue_links_open(p, o.recipient_user_id)::text, o)::jsonb $$;
-- the copy of a sent email: its signing code hidden again
create function app.outbox_code_hide(p_text text, o notification_outbox) returns text
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare t text := p_text; l record;
begin
  if t is null or o.code not like '%signing\_code' then return t; end if;
  for l in select x.id, x.url from app.secret_links x where x.code = o.code and x.event_id is not distinct from o.event_id loop
    t := replace(t, l.url, app.secret_code_mark(l.id));
  end loop;
  return t;
end $$;
-- a signing code sent by text instead: the stored text keeps the mark, the phone sender gets the digits
create function app.phone_body_open(o phone_outbox) returns text
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case when o.notification_id is null or o.body !~ '[(]hidden [0-9a-f]{8}[)]' then o.body
              else coalesce((select app.outbox_text_open(o.body, n) from notification_outbox n where n.id = o.notification_id and n.code like '%signing\_code'), o.body) end $$;
comment on function app.outbox_links_open(jsonb, notification_outbox) is '8051: an email''s values with the person''s own links in place. For the sender only';

create function app.sign_in_links_hide(p jsonb) returns jsonb
language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$
  select case when p::text !~ ('/continue[?]t=[0-9a-f]{64}|' || app.secret_link_re()) then p
              else regexp_replace(regexp_replace(p::text, '/continue[?]t=[0-9a-f]{64}', '/continue?t=(private link)', 'g'), app.secret_link_re(), '(private link)', 'g')::jsonb end
$$;
comment on function app.sign_in_links_hide(jsonb) is '8051: what an Admin list shows of a row written before 8051 (the audit log is append-only and may still hold a link)';
revoke all on function app.continue_links_open(jsonb, uuid), app.secret_link_re(), app.secret_links_keep(jsonb, bigint, text, text), app.secret_links_trg(),
  app.secret_code_mark(uuid), app.outbox_text_open(text, notification_outbox), app.outbox_code_hide(text, notification_outbox), app.phone_body_open(phone_outbox),
  app.outbox_links_open(jsonb, notification_outbox), app.sign_in_links_hide(jsonb) from public, anon, authenticated;
grant execute on function app.continue_links_open(jsonb, uuid), app.secret_link_re(), app.secret_links_keep(jsonb, bigint, text, text), app.secret_links_trg(),
  app.secret_code_mark(uuid), app.outbox_text_open(text, notification_outbox), app.outbox_code_hide(text, notification_outbox), app.phone_body_open(phone_outbox),
  app.outbox_links_open(jsonb, notification_outbox), app.sign_in_links_hide(jsonb) to service_role;

-- a new link: the caller gets the reference, never the token
select pg_temp.patch_fn('app.capture_new_link(uuid,text)'::regprocedure,
  $o$   where user_id = p_user;
  return v_token;$o$,
  $n$   where user_id = p_user;
  delete from app.continue_links where user_id = p_user and created_at < now() - interval '90 days';
  insert into app.continue_links (link_hash, token, user_id, next) values (app.token_hash(v_token), v_token, p_user, coalesce(p_next, '/account'));
  return 'ref-' || app.token_hash(v_token);$n$);

-- the two reads of the sender (supabase/functions/send-outbox)
select pg_temp.patch_fn('app.outbox_claim(integer,timestamp with time zone)'::regprocedure,
  $o$return query select * from app.outbox_claim_pre7315(p_limit, p_now);$o$,
  $n$return query select q.id, q.code, q.category, q.to_address, q.to_name, q.from_address, q.reply_to, app.outbox_text_open(q.subject, o),
         app.outbox_links_open(q.payload, o), q.attempts, q.unsubscribe_url, q.template_html, q.template_text
    from app.outbox_claim_pre7315(p_limit, p_now) with ordinality q(id, code, category, to_address, to_name, from_address, reply_to, subject, payload, attempts, unsubscribe_url, template_html, template_text, n)
    join notification_outbox o on o.id = q.id order by q.n;$n$);
select pg_temp.patch_fn('app.outbox_merge_parts(uuid)'::regprocedure,
  $o$'payload', o.payload,$o$, $n$'payload', app.outbox_links_open(o.payload, o),$n$);
select pg_temp.patch_fn('app.outbox_mark_sent_pre0900(uuid,text,text,timestamp with time zone)'::regprocedure,
  $o$app.render_text(c.subject, o.payload), p_body_text,$o$, $n$app.render_text(c.subject, o.payload), app.outbox_code_hide(p_body_text, o),$n$);
-- the phone sender's claims: a text, a WhatsApp message, a WhatsApp template. A text never carries a sign-in link: it
-- would prove the phone only, and the link opens the account of the email address.
select pg_temp.patch_fn('app.server_phone_due_pre0096(integer)'::regprocedure, $o$'to', o.to_number, 'body', o.body$o$, $n$'to', o.to_number, 'body', app.phone_body_open(o)$n$);
select pg_temp.patch_fn('app.whatsapp_claim(integer)'::regprocedure, $o$returning o.id, o.to_number, o.body)$o$, $n$returning o.id, o.to_number, app.phone_body_open(o) as body)$n$);
select pg_temp.patch_fn('app.text_door(uuid)'::regprocedure, $o$regexp_replace(o.body, '\s+'$o$, $n$regexp_replace(app.phone_body_open(o), '\s+'$n$);

select pg_temp.patch_fn('app.admin_list(uuid,text,jsonb)'::regprocedure,
  $o$return jsonb_build_object('rows', v_rows, 'count', v_count);$o$,
  $n$return jsonb_build_object('rows', app.sign_in_links_hide(v_rows), 'count', v_count);   -- 8051$n$);

-- the copy of a sent email hides an invitation too, and the record of an owner follow-up hides the saved application
select pg_temp.patch_fn('app.redact_links(text,boolean)'::regprocedure, '(?:t|token|', '(?:t|invite|token|');
-- a code texted to somebody comes back from the phone service as a text we sent: its digits read
-- 000000 in the phone inbox (still a code text to app.comms_unmatched and app.sender_is_automated)
select pg_temp.patch_fn('app.redact_links(text,boolean)'::regprocedure,
  $o$  if p_text is null or position('/' in p_text) = 0 then return p_text; end if;$o$,
  $n$  p_text := regexp_replace(p_text, '((?:CarmaCars|signing) code(?::| is) *)[0-9]{4,8}', '\1000000', 'gi');   -- 8051
  if p_text is null or position('/' in p_text) = 0 then return p_text; end if;$n$);
select pg_temp.patch_fn('app.owner_followup_send(uuid)'::regprocedure,
  $o$v_text ->> 'subject', v_text ->> 'body', lower(btrim(l.email)), nullif($o$, $n$v_text ->> 'subject', app.redact_links(v_text ->> 'body'), lower(btrim(l.email)), nullif($n$);

-- 4. The offer email goes to the renter record's address: the link signs in only the account with that same address.
--    It lands on the offer.
select pg_temp.patch_fn('app.offer_continue_link(uuid)'::regprocedure,
  $o$or nullif(u.email, '') is null then return null; end if;$o$,
  $n$or nullif(u.email, '') is null
     or exists (select 1 from renters r where r.id = b.renter_id and nullif(btrim(r.email), '') is not null and lower(btrim(r.email)) <> lower(btrim(u.email))) then return null; end if;$n$);
select pg_temp.patch_fn('app.offer_continue_link(uuid)'::regprocedure,
  $o$'/account/bookings/' || b.booking_number);$o$, $n$'/account/bookings/' || b.booking_number || '/offer');$n$);

-- 5. A link that no longer signs in (already used, replaced by a newer one, out of time, or a reference) still says
--    which page it was for, so /continue can ask for a sign-in and go there.
select pg_temp.patch_fn('app.capture_continue_open(text)'::regprocedure,
  $o$    return jsonb_build_object('ok', false, 'error', 'expired');$o$,
  $n$    return jsonb_build_object('ok', false, 'error', 'expired', 'next', (select l.next from app.continue_links l
      where l.link_hash in (app.token_hash(coalesce(p_token, '')), substring(p_token from '^ref-([0-9a-f]{64})$'))
        and not exists (select 1 from capture_accounts x where x.user_id = l.user_id and x.closed_at is not null) limit 1));$n$);
select pg_temp.patch_fn('app.capture_continue_open(text)'::regprocedure,
  $o$'error', 'used');$o$, $n$'error', 'used', 'next', ca.continue_next);$n$);

-- the rows already stored: a link that still works keeps working for its waiting email, through its reference
create function pg_temp.to_ref(p text) returns text language plpgsql as $$
declare t text; v text := p;
begin
  for t in select distinct (regexp_matches(p, '/continue\?t=([0-9a-f]{64})', 'g'))[1] loop
    insert into app.continue_links (link_hash, token, user_id, next)
    select ca.continue_link_hash, t, ca.user_id, coalesce(ca.continue_next, '/account') from capture_accounts ca where ca.continue_link_hash = app.token_hash(t)
    on conflict do nothing;
    v := replace(v, '/continue?t=' || t, '/continue?t=ref-' || app.token_hash(t));
  end loop;
  return v;
end $$;
update app_events set payload = pg_temp.to_ref(payload::text)::jsonb where payload::text ~ '/continue\?t=[0-9a-f]{64}';
update notification_outbox set payload = pg_temp.to_ref(payload::text)::jsonb where payload::text ~ '/continue\?t=[0-9a-f]{64}';
-- the events first: their emails share the event's links
update app_events set payload = app.secret_links_keep(payload, id, code, null) where payload::text ~ app.secret_link_re() or code in ('renter_signing_code', 'document_signing_code');
update notification_outbox set payload = app.secret_links_keep(payload, event_id, code, to_address) where payload::text ~ app.secret_link_re() or code in ('renter_signing_code', 'document_signing_code');
update app.secret_links l set to_address = (select lower(btrim(o.to_address)) from notification_outbox o where o.event_id = l.event_id and o.audience not like 'staff%'
         and nullif(btrim(o.to_address), '') is not null order by o.created_at, o.id limit 1) where l.to_address is null and l.event_id is not null;
update notifications set url = pg_temp.to_ref(url) where url ~ '/continue\?t=[0-9a-f]{64}';
update messages set body = app.redact_links(body) where body ~ ('/continue[?]t=[0-9a-f]{64}|' || app.secret_link_re());
update recruit_messages set body = app.redact_links(body) where body ~ app.secret_link_re();
update messages set subject = regexp_replace(subject, '\m[0-9]{6}\M', '(hidden)', 'g'), body = regexp_replace(body, '\m[0-9]{6}\M', '(hidden)', 'g')
 where template_code in ('renter_signing_code', 'document_signing_code') and concat(subject, ' ', body) ~ '\m[0-9]{6}\M';
update notifications set title = regexp_replace(title, '\m[0-9]{6}\M', '(hidden)', 'g') where code in ('renter_signing_code', 'document_signing_code') and title ~ '\m[0-9]{6}\M';
update phone_activity set body = app.redact_links(body) where kind = 'text' and body ~* '/continue\?t=[0-9a-f]{64}|(CarmaCars|signing) code(:| is) *[0-9]{4,8}';
update phone_threads set last_preview = app.redact_links(last_preview) where last_preview ~* '(CarmaCars|signing) code(:| is) *[0-9]{4,8}';
update phone_outbox set body = app.redact_links(body) where status not in ('queued', 'sending')
   and body ~* ('/continue[?]t=[0-9a-f]{64}|(CarmaCars|signing) code(:| is) *[0-9]{4,8}|' || app.secret_link_re());

create trigger zzzz_secret_links before insert on app_events for each row execute function app.secret_links_trg();
create trigger zzzz_secret_links before insert or update of payload on notification_outbox for each row execute function app.secret_links_trg();
