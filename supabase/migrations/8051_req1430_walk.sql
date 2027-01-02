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

create function app.continue_links_hide(p jsonb) returns jsonb
language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$
  select case when position('/continue?t=' in p::text) = 0 then p
              else regexp_replace(p::text, '/continue\?t=[0-9a-f]{64}', '/continue?t=(private link)', 'g')::jsonb end
$$;
comment on function app.continue_links_hide(jsonb) is '8051: what an Admin list shows of a row written before 8051 (the audit log is append-only and may still hold a link)';
revoke all on function app.continue_links_open(jsonb, uuid), app.continue_links_hide(jsonb) from public, anon, authenticated;
grant execute on function app.continue_links_open(jsonb, uuid), app.continue_links_hide(jsonb) to service_role;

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
  $n$return query select q.id, q.code, q.category, q.to_address, q.to_name, q.from_address, q.reply_to, q.subject,
         app.continue_links_open(q.payload, o.recipient_user_id), q.attempts, q.unsubscribe_url, q.template_html, q.template_text
    from app.outbox_claim_pre7315(p_limit, p_now) with ordinality q(id, code, category, to_address, to_name, from_address, reply_to, subject, payload, attempts, unsubscribe_url, template_html, template_text, n)
    left join notification_outbox o on o.id = q.id order by q.n;$n$);
select pg_temp.patch_fn('app.outbox_merge_parts(uuid)'::regprocedure,
  $o$'payload', o.payload,$o$, $n$'payload', app.continue_links_open(o.payload, o.recipient_user_id),$n$);

select pg_temp.patch_fn('app.admin_list(uuid,text,jsonb)'::regprocedure,
  $o$return jsonb_build_object('rows', v_rows, 'count', v_count);$o$,
  $n$return jsonb_build_object('rows', app.continue_links_hide(v_rows), 'count', v_count);   -- 8051$n$);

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
update app_events set payload = pg_temp.to_ref(payload::text)::jsonb where payload ->> 'continue_url' ~ '/continue\?t=[0-9a-f]{64}';
update notification_outbox set payload = pg_temp.to_ref(payload::text)::jsonb where payload ->> 'continue_url' ~ '/continue\?t=[0-9a-f]{64}';
update notifications set url = pg_temp.to_ref(url) where url ~ '/continue\?t=[0-9a-f]{64}';
update messages set body = app.redact_links(body) where body ~ '/continue\?t=[0-9a-f]{64}';
update phone_activity set body = app.redact_links(body) where body ~ '/continue\?t=[0-9a-f]{64}';
