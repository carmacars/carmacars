-- REQ-1562 (Jan 1 2027): the Growth agent writes to local newspapers, blogs, car businesses and car rental companies.
-- Everything ships switched off. The agent finds a business and the page where it shows its address; the site reads that page
-- itself (/api/jobs/outreach) and keeps the proof; the letter is a template an Admin can edit, and the agent adds one opening
-- line with no figure in it; the site sends it. The rules of Canada's anti-spam law are here, in code, not in the agent's words:
--   - only an address the business shows on its own website, with no note against such email, read in the last 60 days;
--   - never somebody we already know (customer, owner, partner, insurer, supplier, lead, staff), and one letter per business;
--   - our name, mailing address, the reason and an unsubscribe in every email (the template), and the stop list obeyed;
--   - one letter and one follow-up, none after an answer; a low daily number, on working days in the marketing hours;
--   - one complaint, or more than 3 in 100 returned (at least 2), stops that kind until an Admin starts it again.
-- The wording and the kinds are rows, so another brand fills its own.
set local check_function_bodies = off;

create table public.outreach_kinds (
  kind text primary key check (kind ~ '^[a-z_]{3,30}$'),
  label text not null check (char_length(label) between 2 and 60),
  sort integer not null default 0,
  enabled boolean not null default false,
  enabled_at timestamptz,
  stopped_reason text,
  daily_max integer not null default 5 check (daily_max between 1 and 20),
  follow_up_days integer not null default 7 check (follow_up_days between 4 and 30),
  agent_role text not null references public.agent_roles(role),
  needs_story boolean not null default false,
  who text not null,
  openings text[] not null check (cardinality(openings) between 1 and 9),   -- our own first lines: an agent picks one, it never writes one
  reply_steps text not null,
  subject text not null check (char_length(subject) between 5 and 150),
  letter text not null check (char_length(letter) between 50 and 3000),
  follow_up text not null check (char_length(follow_up) between 30 and 1500),
  updated_by uuid references public.users(id),
  updated_at timestamptz not null default now());
comment on table public.outreach_kinds is 'REQ-1562: the kinds of outreach, each with its own switch, daily number, letter and the agent who takes the answers.';

create table public.outreach_stories (
  slug text primary key check (slug ~ '^[a-z0-9-]{3,60}$'),
  title text not null check (char_length(title) between 10 and 120),
  pitch text not null check (char_length(pitch) between 20 and 400),
  article text not null check (char_length(article) between 200 and 6000),
  sources text[] not null check (cardinality(sources) >= 1),
  is_active boolean not null default true,
  updated_by uuid references public.users(id),
  updated_at timestamptz not null default now());
comment on table public.outreach_stories is 'REQ-1562: suggested articles for the press. Every fact is on one of the pages in sources.';

create table public.outreach_contacts (
  id uuid primary key default gen_random_uuid(),
  kind text not null references public.outreach_kinds(kind),
  organization text not null check (char_length(organization) between 2 and 160),
  person text check (char_length(person) <= 100),
  role text check (char_length(role) <= 120),
  city text check (char_length(city) <= 80),
  email text not null check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' and char_length(email) <= 200),
  page_url text not null check (page_url ~ '^https?://[^\s]+$' and char_length(page_url) <= 500),
  story text references public.outreach_stories(slug),
  opening text not null,
  status text not null default 'checking' check (status in ('checking', 'ready', 'held', 'sent', 'replied', 'declined', 'published', 'bounced', 'closed')),
  reason text,
  proof jsonb,
  proof_at timestamptz,
  checks integer not null default 0,
  next_check_at timestamptz not null default now(),
  replied_at timestamptz,
  reply_from text,
  published_url text check (published_url ~ '^https?://[^\s]+$' and char_length(published_url) <= 500),
  published_at timestamptz,
  note text check (char_length(note) <= 500),
  added_by uuid references public.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create unique index outreach_contacts_email on public.outreach_contacts (email);
create index outreach_contacts_status on public.outreach_contacts (status, kind, created_at);
create index outreach_contacts_kind on public.outreach_contacts (kind);
create index outreach_contacts_story on public.outreach_contacts (story);
create index outreach_kinds_agent_role on public.outreach_kinds (agent_role);
insert into public.task_rules (task_type, queue, title, priority, due_kind, due_amount, description, auto_close, auto_close_note, admin_only) values
  ('outreach_stopped', 'admin', 'Outreach stopped', 'high', 'business_days', 1,
   'REQ-1562: a spam complaint or too many returned letters stopped one kind of letter. Nothing more of it is sent.', 'person', 'Done when the letters were read', 'Only an Admin starts letters to businesses again.');
comment on table public.outreach_contacts is 'REQ-1562: the businesses found for outreach, with the page that shows the address and when the site read it.';

create table public.outreach_messages (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.outreach_contacts(id),
  step integer not null check (step in (1, 2)),
  subject text not null,
  body text not null,
  outbox_id uuid references public.notification_outbox(id),
  created_at timestamptz not null default now(),
  unique (contact_id, step));
create index outreach_messages_outbox on public.outreach_messages (outbox_id);

do $$ declare t text; begin
  foreach t in array array['outreach_kinds', 'outreach_stories', 'outreach_contacts', 'outreach_messages'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy admin_all on public.%I for all to authenticated using (app.is_admin()) with check (app.is_admin())', t);
    execute format('create trigger audit_%s after insert or delete or update on public.%I for each row execute function app.audit_row()', t, t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- who may be written to
create function app.outreach_host(p_url text) returns text language sql immutable as
$$ select substring(lower(btrim(p_url)) from '^https?://(?:[^/@]*@)?(?:www\.)?([^/:?#]+)') $$;

create function app.outreach_shared_mail(p_host text) returns boolean language sql immutable as
$$ select coalesce(p_host ~ '^((gmail|googlemail|hotmail|outlook|live|msn|yahoo|ymail|icloud|me|aol|proton|protonmail|gmx|mail|rogers|bell|sympatico|cogeco|telus|shaw)\.(com|ca|net|me)|hotmail\.co\.uk|yahoo\.co\.uk|bellnet\.ca)$', false) $$;

-- a page of somebody else that lists businesses: an address there was not published by the business itself
create function app.outreach_listing_site(p_host text) returns boolean language sql immutable as
$$ select coalesce(p_host ~ '(^|\.)(facebook|instagram|linkedin|twitter|x|tiktok|youtube|reddit|yelp|yellowpages|canpages|411|bbb|google|bing|kijiji|craigslist|autotrader|cargurus|carfax|turo|tripadvisor|foursquare|mapquest|cylex|hotfrog|manta|zoominfo|rocketreach|apollo|hunter|crunchbase|indeed|glassdoor|wikipedia)\.[a-z.]{2,6}$', false) $$;

-- the part of a host one business registers: news.smith.ca and www.smith.ca are both smith.ca. A page on a site builder keeps its whole host.
create function app.outreach_domain(p_host text) returns text language sql immutable as
$$ select case when lower(p_host) ~ '\.(wixsite|wordpress|squarespace|blogspot|weebly|webflow|myshopify|godaddysites|business|square|substack|netlify|github|pages)\.[a-z]{2,4}$' then lower(p_host)
     else substring(lower(p_host) from '([^.]+(?:\.(?:on|qc|bc|ab|mb|sk|ns|nb|co|com|org|net))?\.[^.]+)$') end $$;
create function app.outreach_mail_domain(p_email text) returns text language sql immutable as
$$ select case when not app.outreach_shared_mail(split_part(lower(btrim(p_email)), '@', 2)) then app.outreach_domain(split_part(lower(btrim(p_email)), '@', 2)) end $$;
-- a business's name to compare: "The Smith Motors Inc." is smithmotors. Too short a name says nothing
create function app.outreach_name(p text) returns text language sql immutable as
$$ select case when char_length(x) >= 4 then x end from (select regexp_replace(regexp_replace(replace(translate(lower(coalesce(p, '')), 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy'), '&', ' and '), '\m(inc|incorporated|ltd|limited|corp|corporation|co|company|the)\M', ' ', 'g'), '[^a-z0-9]+', '', 'g') x) q $$;

-- does this domain carry the name of the business? A directory has the shop's name in its page, never in its domain. A word that
-- any shop or any town could have says nothing. p_strict (a gmail address): the domain is the name, or its first part
create function app.outreach_own_site(p_name text, p_host text, p_strict boolean) returns boolean
language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$
  with d as (select regexp_replace(split_part(app.outreach_domain(p_host), '.', 1), '[^a-z0-9]', '', 'g') l, app.outreach_name(p_name) n),
  w as (select exists (select 1 from regexp_split_to_table(translate(lower(p_name), 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿ''’', 'aaaaaaceeeeiiiinooooouuuuyy'), '[^a-z0-9]+') x, d
     where char_length(x) >= 3 and position(x in d.l) > 0
       and x !~ '^(auto|autos|automotive|body|autobody|shops?|cars?|rentals?|rent|leas(e|ing)|limo\w*|motors?|collision|repairs?|cent(er|re)|services?|news|newspaper|magazine|blog|media|press|post|times|daily|weekly|local|community|business|company|group|dealers?|sales|toronto|greater|area|ontario|canada|canadian|markham|vaughan|brampton|mississauga|scarborough|etobicoke|york|north|east|west|south|downtown|oshawa|ajax|pickering|whitby|durham|peel|halton|oakville|burlington|milton|hamilton|richmond|hill|newmarket|aurora|from|with|your|best|city|town|the|and|for|our|new|all|one|inc|ltd|gta)$') own)
  select coalesce(d.l = d.n or d.l = regexp_replace(replace(lower(p_name), '&', 'and'), '[^a-z0-9]+', '', 'g') or (w.own and (not p_strict or (char_length(d.l) >= 6 and position(d.l in d.n) = 1))), false) from d, w $$;

-- null: may be written to. Else the reason not to. Somebody we know is found by the address, the domain of the address or of the
-- page, and the name. p_id: the contact itself, left out of "already on the list"
create function app.outreach_block(p_email text, p_page text, p_name text, p_id uuid default null) returns text
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  e text := lower(btrim(coalesce(p_email, '')));
  h text := split_part(e, '@', 2);
  page text := app.outreach_host(p_page);
  own text[] := array_remove(array[app.outreach_mail_domain(e), app.outreach_domain(page)], null);
  nm text := app.outreach_name(p_name);
begin
  if e !~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then return 'Not an email address'; end if;
  if page is null or app.outreach_listing_site(page) then return 'The page is a directory or a social page: give the page on the business''s own website'; end if;
  if app.sender_is_automated(e, null) or app.email_is_our_company(e) or concat_ws(' ', h, page) ~ '(^|[. ])(carmacars\.ca|blindspotcarrental\.ca)( |$)' then return 'A machine''s mailbox or our own'; end if;
  if split_part(e, '@', 1) ~ '^(careers?|jobs?|hr|recruit\w*|resumes?|privacy|legal|abuse|webmaster|billing|accounts?|accounting|payables?|invoices?|complaints?|security)$' then
    return 'That mailbox is for something else: use the one for news, partners or general questions';
  end if;
  if concat_ws(' ', h, page) ~ '(^|[. ])(gc\.ca|gov\.[a-z.]+|ontario\.ca|toronto\.ca)( |$)' then return 'A government address'; end if;
  -- never an insurer, a broker or an adjuster, whether we know them or not
  if concat_ws(' ', p_name, h, page) ~* '(insurance|assurance|insurer|underwrit|broker|\madjust(er|ers|ing)\M)' or app.email_from_insurer(e)
     or exists (select 1 from insurers i where e in (lower(i.billing_email), lower(i.claims_email)) or app.outreach_mail_domain(i.billing_email) = any(own) or app.outreach_mail_domain(i.claims_email) = any(own) or app.outreach_name(i.name) = nm) then return 'An insurer or a broker: we do not write to them'; end if;
  if app.email_suppressed(e, true) then return 'On the stop list: unsubscribed, returned or complained'; end if;
  if exists (select 1 from users u where lower(u.email) = e or app.outreach_mail_domain(u.email) = any(own)) or exists (select 1 from user_email_aliases a where lower(a.email) = e)
     or exists (select 1 from renters r where lower(r.email) = e or app.outreach_mail_domain(r.email) = any(own))
     or exists (select 1 from drivers d where lower(d.email) = e or app.outreach_mail_domain(d.email) = any(own)) or app.comms_renter(e, null) is not null then
    return 'Already a customer or staff';
  end if;
  if exists (select 1 from owners o where lower(o.email) = e or app.outreach_mail_domain(o.email) = any(own) or nm in (app.outreach_name(o.corporation_name), app.outreach_name(o.legal_name)))
     or exists (select 1 from investors i where lower(i.email) = e) or exists (select 1 from owner_cosigners c where lower(c.email) = e) then return 'Already an owner or investor'; end if;
  if exists (select 1 from partners p where lower(p.email) = e or app.outreach_mail_domain(p.email) = any(own) or app.outreach_domain(app.outreach_host(p.site_url)) = any(own) or nm in (app.outreach_name(p.business_name), app.outreach_name(p.legal_name)))
     or exists (select 1 from partner_signups p where lower(p.email) = e or app.outreach_mail_domain(p.email) = any(own) or app.outreach_domain(app.outreach_host(regexp_replace(p.website, '^(?!https?://)', 'https://', 'i'))) = any(own) or app.outreach_name(p.company) = nm)
     or exists (select 1 from partner_invites p where lower(p.email) = e or app.outreach_mail_domain(p.email) = any(own) or app.outreach_name(p.business_name) = nm)
     or exists (select 1 from referral_partners p where e in (lower(p.email), lower(p.billing_email)) or app.outreach_mail_domain(p.email) = any(own) or app.outreach_name(p.business_name) = nm) then return 'Already a partner, or asked to be one'; end if;
  if (app.email_sender_known(e)).id is not null or exists (select 1 from suppliers s where lower(s.contact_email) = e or app.outreach_mail_domain(s.contact_email) = any(own) or app.outreach_domain(app.outreach_host(s.url)) = any(own) or app.outreach_name(s.name) = nm) then return 'A supplier or service we use'; end if;
  if exists (select 1 from leads l where lower(btrim(l.email)) = e or app.outreach_mail_domain(l.email) = any(own) or app.outreach_name(l.business_name) = nm) then return 'Already a lead: Sales has them'; end if;
  if exists (select 1 from job_applications j where lower(j.email) = e) then return 'Applied for a job here'; end if;
  if exists (select 1 from inbound_emails i where lower(i.from_address) = e or app.outreach_mail_domain(i.from_address) = any(own))
     or exists (select 1 from chat_conversations v where lower(v.email) = e or app.outreach_mail_domain(v.email) = any(own) or app.outreach_name(v.name) = nm) then return 'They already write to us'; end if;
  if exists (select 1 from marketing_contacts m where lower(m.email) = e or app.outreach_mail_domain(m.email) = any(own)) then return 'Already on our marketing list'; end if;
  if exists (select 1 from outreach_contacts c where c.id is distinct from p_id and (c.email = e or app.outreach_mail_domain(c.email) = any(own) or app.outreach_domain(app.outreach_host(c.page_url)) = any(own)
               or app.outreach_name(c.organization) = nm)) then return 'This business is already on the list'; end if;
  return null;
end $$;

create function app.outreach_render(c public.outreach_contacts, p_step integer) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  k outreach_kinds; s outreach_stories; ps program_settings := app.settings();
  v_subject text; v_body text; v_pairs jsonb; x record;
begin
  select * into k from outreach_kinds where kind = c.kind;
  select * into s from outreach_stories where slug = c.story;
  v_pairs := jsonb_build_object('hello', 'Hello' || coalesce(' ' || nullif(btrim(c.person), ''), '') || ',', 'organization', c.organization, 'opening', btrim(c.opening),
    'brand', coalesce(nullif(btrim(ps.company_trade_name), ''), 'Us'), 'site', regexp_replace(ps.notify_base_url, '/+$', ''),
    'story_title', coalesce(s.title, ''), 'story_pitch', coalesce(s.pitch, ''),
    'article', coalesce(s.article || E'\n\nSources:\n' || array_to_string(s.sources, E'\n'), ''));
  v_subject := k.subject;
  v_body := case p_step when 1 then k.letter else k.follow_up end;
  if p_step = 2 then v_subject := 'Following up: ' || v_subject; end if;
  for x in select key, value from jsonb_each_text(v_pairs) loop
    v_subject := replace(v_subject, '{{' || x.key || '}}', x.value);
    v_body := replace(v_body, '{{' || x.key || '}}', x.value);
  end loop;
  return jsonb_build_object('subject', left(regexp_replace(v_subject, '\s+', ' ', 'g'), 200), 'body', v_body);
end $$;

-- ---------------------------------------------------------------- the page check (the site reads it: /api/jobs/outreach)
-- taking one counts as a try, so a page that stops the job is not read for ever
create function app.outreach_checks_due(p_limit integer default 3) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v jsonb;
begin
  update outreach_contacts set status = 'held', reason = 'The page could not be read', updated_at = now() where status = 'checking' and checks >= 3 and next_check_at <= now();
  with due as (select id from outreach_contacts where status = 'checking' and next_check_at <= now() and kind in (select k.kind from outreach_kinds k where k.enabled) order by next_check_at limit least(p_limit, 20) for update skip locked),
  took as (update outreach_contacts c set checks = checks + 1, next_check_at = now() + interval '3 hours' from due where c.id = due.id returning c.*)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'url', page_url, 'email', email, 'organization', organization, 'person', person)), '[]'::jsonb) into v from took;
  return v;
end $$;

-- p: {id, read: bool, url (after redirects), shown: bool, named: bool (the page names the business), person: bool (it names the person), refuses: text}
create function app.outreach_checked(p jsonb) returns text
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  c outreach_contacts; v_why text; v_page text; v_mail text;
begin
  select * into c from outreach_contacts where id = (p ->> 'id')::uuid and status = 'checking' for update;
  if c.id is null then return null; end if;
  if not coalesce((p ->> 'read')::boolean, false) then
    if c.checks < 3 then return 'checking'; end if;   -- read again in 3 hours
    v_why := 'The page could not be read';
  else
    v_page := app.outreach_host(coalesce(p ->> 'url', c.page_url));
    v_mail := split_part(c.email, '@', 2);
    v_why := case
      when app.outreach_listing_site(v_page) then 'The page is a directory or a social page'
      when not coalesce((p ->> 'shown')::boolean, false) then 'The page does not show this address'
      when nullif(btrim(p ->> 'refuses'), '') is not null then 'The page asks not to be written to: ' || left(p ->> 'refuses', 160)
      when not coalesce((p ->> 'named')::boolean, false) then 'The page does not name this business'
      -- published by the business itself: on a site whose address carries its name, and an address of that site or a shared mailbox (gmail)
      when not (((v_page = v_mail or v_page like '%.' || v_mail or v_mail like '%.' || v_page) and app.outreach_own_site(c.organization, v_page, false))
                or (app.outreach_shared_mail(v_mail) and app.outreach_own_site(c.organization, v_page, true))) then 'The page is not this business''s own website'
      else coalesce(app.outreach_block(c.email, c.page_url, c.organization, c.id), app.outreach_block(c.email, coalesce(p ->> 'url', c.page_url), c.organization, c.id)) end;
  end if;
  update outreach_contacts set status = case when v_why is null then 'ready' else 'held' end, reason = v_why, proof_at = now(),
         person = case when (p ->> 'person')::boolean then person end,   -- a name their page does not show is not used
         proof = jsonb_build_object('url', coalesce(p ->> 'url', c.page_url), 'email', c.email, 'read_at', now()), updated_at = now() where id = c.id;
  return case when v_why is null then 'ready' else 'held' end;
end $$;

-- ---------------------------------------------------------------- sending
create function app.outreach_stop(p_kind text, p_why text) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  perform pg_advisory_xact_lock(8015);   -- a run in progress ends first
  update outreach_kinds set enabled = false, stopped_reason = p_why, updated_at = now() where kind = p_kind;
  -- what waits is not sent; a letter that never left can go later
  with q as (update notification_outbox o set status = 'skipped', status_reason = 'outreach is off', dedupe_key = o.dedupe_key || ':off:' || o.id   /* so that it can go later */
               from outreach_messages m join outreach_contacts c on c.id = m.contact_id
              where o.id = m.outbox_id and c.kind = p_kind and o.status in ('queued', 'delayed') returning o.id),
  m as (delete from outreach_messages x using q where x.outbox_id = q.id returning x.contact_id, x.step)
  update outreach_contacts c set status = 'ready', updated_at = now() from m where c.id = m.contact_id and m.step = 1 and c.status = 'sent';
end $$;

-- how the letters sent since the kind was switched on were taken
create function app.outreach_health(p_kind text) returns table (sent bigint, bounced bigint, complained bigint)
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select count(distinct m.id) filter (where o.status = 'sent'),
         count(distinct c.id) filter (where s.reason = 'bounce'), count(distinct c.id) filter (where s.reason = 'complaint')
    from outreach_kinds k join outreach_contacts c on c.kind = k.kind join outreach_messages m on m.contact_id = c.id
    left join notification_outbox o on o.id = m.outbox_id
    left join email_suppressions s on s.email = c.email and s.reason in ('bounce', 'complaint') and s.created_at >= m.created_at
   where k.kind = p_kind and m.created_at >= coalesce(k.enabled_at, '-infinity') $$;

create function app.outreach_wanted(p_kind text) returns integer
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  -- two days of letters; nothing is looked for while the kind is off
  select greatest(0, 2 * k.daily_max
           - (select count(*) from outreach_contacts c where c.kind = k.kind and c.status in ('checking', 'ready')))::integer
    from outreach_kinds k where k.kind = p_kind and k.enabled $$;

-- the owner's limit for all kinds together (Jan 1 2027: "at most 20 first letters and follow-ups a day in total, working days only")
create function app.outreach_total_max() returns integer language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$ select 20 $$;

-- what counts for today: sent or being sent since midnight and, for p_waiting, what was made and has not left yet
create function app.outreach_today(p_kind text, p_now timestamptz, p_waiting boolean) returns integer
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select count(*)::integer from outreach_messages m join outreach_contacts c on c.id = m.contact_id join notification_outbox o on o.id = m.outbox_id
   where (p_kind is null or c.kind = p_kind)
     and (o.status = 'sending' or (o.status = 'sent' and o.sent_at >= app.local_midnight(app.local_date(p_now))) or (p_waiting and o.status in ('queued', 'delayed'))) $$;

-- the same rules again at the moment of sending: a letter held by the marketing maximum on Friday does not leave on Saturday, held
-- ones count in the next day's number, and one to a business we know by now is not sent
create function app.outreach_claim_check(p_now timestamptz) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  ps program_settings; v_local timestamp := p_now at time zone 'America/Toronto'; v_open boolean; v_next date; v_why text; x record;
  v_kind jsonb := '{}'; v_all integer;
begin
  if not exists (select 1 from notification_outbox o where o.code = 'outreach_letter' and o.status in ('queued', 'delayed') and (o.send_after <= p_now or o.status_reason like 'held for booking%')) then return; end if;
  perform pg_advisory_xact_lock(8015);
  ps := app.settings();
  v_open := app.is_business_day(v_local::date) and v_local::time >= ps.notify_marketing_from and v_local::time < ps.notify_marketing_until;
  v_next := case when v_local::time < ps.notify_marketing_from then v_local::date else v_local::date + 1 end;
  while not app.is_business_day(v_next) loop v_next := v_next + 1; end loop;
  v_all := app.outreach_today(null, p_now, false);
  for x in select o.id, c.id contact, c.email, c.page_url, c.organization, k.kind, k.enabled, k.daily_max
             from notification_outbox o left join outreach_messages m on m.outbox_id = o.id left join outreach_contacts c on c.id = m.contact_id left join outreach_kinds k on k.kind = c.kind
            where o.code = 'outreach_letter' and o.status in ('queued', 'delayed') and (o.send_after <= p_now or o.status_reason like 'held for booking%')   -- the email reserve lets its own go in the same call
            order by o.created_at, o.id loop
    if x.enabled is not true then
      update notification_outbox o set status = 'skipped', status_reason = 'outreach is off', updated_at = now() where o.id = x.id;
      continue;
    end if;
    if not v_kind ? x.kind then v_kind := v_kind || jsonb_build_object(x.kind, app.outreach_today(x.kind, p_now, false)); end if;
    if not v_open or v_all >= app.outreach_total_max() or (v_kind ->> x.kind)::integer >= x.daily_max then
      update notification_outbox o set status = 'delayed', status_reason = 'outreach: next working day', updated_at = now(),
             send_after = (v_next + ps.notify_marketing_from) at time zone 'America/Toronto' where o.id = x.id;
      continue;
    end if;
    v_why := app.outreach_block(x.email, x.page_url, x.organization, x.contact);
    if v_why is not null then
      update notification_outbox o set status = 'skipped', status_reason = left(v_why, 120), updated_at = now() where o.id = x.id;
      update outreach_contacts set status = 'held', reason = v_why, updated_at = now() where id = x.contact and status = 'sent';
      continue;
    end if;
    v_all := v_all + 1;
    v_kind := v_kind || jsonb_build_object(x.kind, (v_kind ->> x.kind)::integer + 1);
  end loop;
end $$;

create function app.outreach_run(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  ps program_settings := app.settings();
  v_local timestamp := p_now at time zone 'America/Toronto';
  k outreach_kinds; c outreach_contacts; h record; v jsonb; v_why text; v_step integer; v_token uuid; v_out uuid; v_status text;
  n integer := 0; v_need text;
begin
  perform pg_advisory_xact_lock(8015);
  update outreach_contacts x set status = 'bounced', reason = 'The email came back', updated_at = now()
   where x.status = 'sent' and exists (select 1 from email_suppressions s where s.email = x.email and s.reason = 'bounce' and s.lifted_at is null);
  update outreach_contacts x set status = 'declined', reason = 'Asked us to stop', updated_at = now()
   where x.status in ('sent', 'replied') and exists (select 1 from email_suppressions s where s.email = x.email and s.reason in ('complaint', 'unsubscribe') and s.lifted_at is null);
  update outreach_contacts x set status = 'held', reason = 'The letter was not sent: ' || coalesce(o.status_reason, o.status), updated_at = now()
    from outreach_messages m join notification_outbox o on o.id = m.outbox_id
   where x.status = 'sent' and m.contact_id = x.id and m.step = 1 and o.status in ('failed', 'suppressed', 'skipped');
  for k in select * from outreach_kinds where enabled loop
    select * into h from app.outreach_health(k.kind);
    if h.complained > 0 or (h.bounced >= 2 and h.bounced * 100 > 3 * h.sent) then
      v_why := case when h.complained > 0 then 'Somebody marked a letter as spam' else format('%s of %s letters came back', h.bounced, h.sent) end;
      perform app.outreach_stop(k.kind, v_why);
      perform app.raise_task(p_type => 'outreach_stopped', p_queue => 'admin', p_priority => 'high', p_title => 'Outreach stopped: ' || k.label,
        p_detail => v_why || '. Nothing more is sent. Read the letters in Marketing > Outreach before you start it again.', p_dedupe => 'outreach_stopped:' || k.kind);
    end if;
  end loop;
  if not app.is_business_day(v_local::date) or v_local::time < ps.notify_marketing_from or v_local::time >= ps.notify_marketing_until then return jsonb_build_object('sent', 0); end if;

  -- no mailing address, no letter (the law asks for it)
  if app.company_address() is not null then
    for k in select * from outreach_kinds where enabled order by sort loop
      exit when app.outreach_today(null, p_now, true) >= app.outreach_total_max();
      continue when app.outreach_today(k.kind, p_now, true) >= k.daily_max;
      -- one a run: a follow-up first, then the oldest ready one
      c := null; v_step := 2;
      select x.* into c from outreach_contacts x join outreach_messages m on m.contact_id = x.id and m.step = 1 join notification_outbox o on o.id = m.outbox_id
       where x.kind = k.kind and x.status = 'sent' and o.status = 'sent' and o.sent_at <= p_now - make_interval(days => k.follow_up_days)
         and o.sent_at > p_now - interval '45 days'   -- switched off for long: an old letter gets no late follow-up
         and not exists (select 1 from outreach_messages m2 where m2.contact_id = x.id and m2.step = 2)
       order by o.sent_at limit 1 for update of x;
      if c.id is null then
        v_step := 1;
        select x.* into c from outreach_contacts x where x.kind = k.kind and x.status = 'ready' order by x.created_at limit 1 for update;
      end if;
      continue when c.id is null;
      if v_step = 1 and c.proof_at < p_now - interval '60 days' then
        update outreach_contacts set status = 'checking', checks = 0, next_check_at = now(), updated_at = now() where id = c.id;
        continue;
      end if;
      v_why := app.outreach_block(c.email, c.page_url, c.organization, c.id);   -- again before each letter: they may be a customer or a lead by now
      if k.needs_story and not exists (select 1 from outreach_stories s where s.slug = c.story and s.is_active) then v_why := 'Its story is switched off'; end if;
      if v_why is not null then
        update outreach_contacts set status = 'held', reason = v_why, updated_at = now() where id = c.id;
        continue;
      end if;
      v := app.outreach_render(c, v_step);
      v_token := gen_random_uuid();
      insert into notification_outbox (code, category, priority, audience, to_address, to_name, entity, entity_id, payload, dedupe_key, status, send_after, unsubscribe_token)
      select nc.code, 'marketing', nc.priority, nc.audience, c.email, c.organization, 'outreach', c.id,
             jsonb_build_object('subject_line', v ->> 'subject', 'message_body', v ->> 'body', 'consent_reason', c.organization || ' shows this address on its website',
                                'unsubscribe_url', ps.notify_base_url || ps.notify_unsubscribe_path || '?token=' || v_token::text),
             'outreach:' || c.id || ':' || v_step, 'queued', p_now, v_token
        from notification_catalogue nc where nc.code = 'outreach_letter'
      on conflict do nothing
      returning id, status into v_out, v_status;
      continue when v_out is null;
      insert into outreach_messages (contact_id, step, subject, body, outbox_id, created_at) values (c.id, v_step, v ->> 'subject', v ->> 'body', v_out, p_now);
      update outreach_contacts set status = case when v_status in ('queued', 'delayed') then 'sent' else 'held' end,
             reason = case when v_status in ('queued', 'delayed') then null else 'Not sent: the address may not be written to' end, updated_at = now() where id = c.id;
      n := n + 1;
    end loop;
  end if;

  -- the Growth agent finds more, once a working day, while a kind wants some
  select string_agg(format('%s: %s', x.kind, app.outreach_wanted(x.kind)), ', ' order by x.sort) into v_need from outreach_kinds x where app.outreach_wanted(x.kind) > 0;
  if v_need is not null and not exists (select 1 from agent_escalations e where e.source = 'routine' and e.source_ref = 'outreach:' || v_local::date) then
    perform app.agent_enqueue('growth', 'routine', 'outreach:' || v_local::date, 'Outreach: find who to write to',
      'Do the Outreach section of your instructions now and nothing else. Call outreach first. Still wanted: ' || v_need || '. At most 6 in this run.', null, 4);
  end if;
  return jsonb_build_object('sent', n);
end $$;

-- ---------------------------------------------------------------- the answers
-- the contact an address belongs to, once we have written to it, for 90 days: the address itself, or a colleague who quotes our
-- subject (then kept as reply_from). Another person at a big company who writes about a rental stays a customer.
create function app.outreach_of(p_email text, p_subject text default null) returns public.outreach_contacts
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select c.* from outreach_contacts c
   where (c.email = lower(btrim(p_email)) or c.reply_from = lower(btrim(p_email))
          or (split_part(c.email, '@', 2) = split_part(lower(btrim(p_email)), '@', 2)
              and exists (select 1 from outreach_messages m where m.contact_id = c.id and position(lower(m.subject) in lower(coalesce(p_subject, ''))) > 0)))
     and exists (select 1 from outreach_messages m join notification_outbox o on o.id = m.outbox_id where m.contact_id = c.id and o.status in ('sent', 'sending'))
     and c.updated_at > now() - interval '90 days'
   order by (c.email = lower(btrim(p_email))) desc, c.updated_at desc limit 1 $$;

-- the sender's own words, without the email they answer (Outlook's line and "From:" too)
create function app.email_own_words(p text) returns text language sql immutable set search_path to 'public', 'app', 'pg_temp' as
$_$ select btrim(regexp_replace(replace(coalesce(p, ''), E'\r', ''), E'(^|\n)\\s*(>|On [^\n]{0,160}\n?[^\n]{0,80}wrote:|-{2,} ?(Original|Forwarded) |_{5,}|\\*?(From|De)\\*?: [^\n]+\n\\s*\\*?(Sent|Date|To|Subject|Envoy[^ :]*|Objet)\\*?: |You are receiving this because ).*$', '')) $_$;
revoke all on function app.email_own_words(text) from public, anon, authenticated;
grant execute on function app.email_own_words(text) to service_role;

create function app.outreach_reply(p_from text, p_subject text, p_body text) returns boolean
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $_$
declare
  c outreach_contacts;
  v_from text := lower(btrim(p_from));
  -- their own words: our letter, quoted below them, holds "Unsubscribe"
  v_top text := app.email_own_words(p_body);
  v_stop boolean;
begin
  if (app.outreach_of(p_from, p_subject)).id is null then return false; end if;   -- other mail never waits for a run
  perform pg_advisory_xact_lock(8015);
  c := app.outreach_of(p_from, p_subject);
  if c.id is null then return false; end if;
  v_stop := v_top ~* '\m(unsubscribe|remove (me|us)|take (me|us) off|(do not|don.?t|stop) (e-?mail|contact|writ|send)\w*|not interested|no thank)' or v_top ~* '^\s*stop\M';
  update notification_outbox o set status = 'skipped', status_reason = 'they answered' from outreach_messages m
   where m.contact_id = c.id and o.id = m.outbox_id and o.status in ('queued', 'delayed');
  if v_stop then
    insert into email_suppressions (email, scope, reason, detail)
    select distinct x, 'marketing', 'unsubscribe', 'asked in an answer to an outreach letter' from unnest(array[c.email, v_from]) x
    on conflict (email, scope) where lifted_at is null do nothing;
  end if;
  update outreach_contacts set status = case when v_stop then 'declined' when status = 'published' then status else 'replied' end,
         reason = case when v_stop then 'Asked us to stop, or said no' end, replied_at = coalesce(replied_at, now()), reply_from = v_from, updated_at = now() where id = c.id;
  return true;
end $_$;

create function app.outreach_inbound() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if not new.automated and new.renter_id is null and new.owner_id is null and coalesce(new.subject, '') !~* '(out of (the )?office|automatic reply|auto-?reply|undeliver|delivery status)' then
    perform app.outreach_reply(new.from_address, new.subject, new.body);
  end if;
  return new;
exception when others then
  raise warning 'outreach answer not read: %', sqlerrm;   -- an email is always kept
  return new;
end $$;
create trigger inbound_emails_outreach after insert on public.inbound_emails for each row execute function app.outreach_inbound();

-- ---------------------------------------------------------------- Admin and the connector
create function app.outreach_read(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if not app.user_is_admin(p_by) then raise exception 'Admin only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'address_set', app.company_address() is not null,
    'kinds', (select jsonb_agg(jsonb_build_object('kind', k.kind, 'label', k.label, 'enabled', k.enabled, 'stopped_reason', k.stopped_reason, 'daily_max', k.daily_max,
        'agent', k.agent_role, 'who', k.who, 'openings', k.openings, 'needs_story', k.needs_story, 'wanted', coalesce(app.outreach_wanted(k.kind), 0), 'subject', k.subject, 'letter', k.letter, 'follow_up', k.follow_up,
        'ready', (select count(*) from outreach_contacts c where c.kind = k.kind and c.status = 'ready'),
        'sent', (select count(*) from outreach_messages m join outreach_contacts c on c.id = m.contact_id join notification_outbox o on o.id = m.outbox_id where c.kind = k.kind and m.step = 1 and o.status = 'sent'),
        'replied', (select count(*) from outreach_contacts c where c.kind = k.kind and c.replied_at is not null),
        'published', (select count(*) from outreach_contacts c where c.kind = k.kind and c.published_at is not null),
        'sample', (select app.outreach_render(c, 1) || jsonb_build_object('organization', c.organization, 'page', c.page_url) from outreach_contacts c where c.kind = k.kind and c.status in ('ready', 'sent')
                    order by (c.status = 'ready') desc, c.created_at limit 1)) order by k.sort) from outreach_kinds k),
    'stories', (select coalesce(jsonb_agg(to_jsonb(s) - 'updated_by' order by s.slug), '[]'::jsonb) from outreach_stories s),
    'contacts', (select coalesce(jsonb_agg(x.j), '[]'::jsonb) from (
        select jsonb_build_object('id', c.id, 'kind', c.kind, 'organization', c.organization, 'person', c.person, 'role', c.role, 'city', c.city, 'email', c.email, 'page_url', c.page_url, 'story', c.story,
                 'opening', c.opening, 'status', c.status, 'reason', c.reason, 'proof_at', c.proof_at, 'sent_at', (select min(o.sent_at) from outreach_messages m join notification_outbox o on o.id = m.outbox_id where m.contact_id = c.id),
                 'replied_at', c.replied_at, 'published_url', c.published_url, 'note', c.note, 'created_at', c.created_at) j
          from outreach_contacts c order by c.updated_at desc limit 200) x));
end $$;

-- the agent's view: short, without the letters
create function app.outreach_tool(p_by uuid) returns jsonb
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select jsonb_build_object(
    'kinds', (select jsonb_agg((k.j - array['letter', 'follow_up', 'subject', 'sample']) order by k.n) from jsonb_array_elements(r.v -> 'kinds') with ordinality k(j, n)),
    'stories', (select coalesce(jsonb_agg(jsonb_build_object('slug', s ->> 'slug', 'title', s ->> 'title', 'pitch', s ->> 'pitch')), '[]'::jsonb) from jsonb_array_elements(r.v -> 'stories') s where (s ->> 'is_active')::boolean),
    'contacts', (select coalesce(jsonb_agg(jsonb_build_object('id', c ->> 'id', 'kind', c ->> 'kind', 'organization', c ->> 'organization', 'site', app.outreach_host(c ->> 'page_url'), 'status', c ->> 'status', 'reason', c ->> 'reason')), '[]'::jsonb) from jsonb_array_elements(r.v -> 'contacts') c))
    from (select app.outreach_read(p_by) v offset 0) r $$;

create function app.outreach_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  c outreach_contacts; k outreach_kinds; v_why text; v_out text := nullif(p ->> 'outcome', '');
  v_url text := nullif(btrim(coalesce(p ->> 'published_url', '')), '');
begin
  if not app.user_is_admin(p_by) then raise exception 'Admin only' using errcode = '42501'; end if;
  if nullif(p ->> 'id', '') is null then
    select * into k from outreach_kinds where kind = p ->> 'kind';
    if k.kind is null then raise exception 'kind: one of %', (select string_agg(kind, ', ' order by sort) from outreach_kinds) using errcode = '22023'; end if;
    if k.needs_story and not exists (select 1 from outreach_stories s where s.slug = p ->> 'story' and s.is_active) then raise exception 'story: choose one of the stories' using errcode = '22023'; end if;
    if char_length(btrim(coalesce(p ->> 'organization', ''))) < 2 then raise exception 'organization: the name on their website' using errcode = '22023'; end if;
    if char_length(p ->> 'organization') > 80 or p ->> 'organization' ~ '[/:@]' or (p ->> 'organization' ~* '\.[a-z]{2,}' and lower(btrim(p ->> 'organization')) is distinct from app.outreach_host(p ->> 'page_url')) then
      raise exception 'organization: only its name' using errcode = '22023';
    end if;
    if concat(p ->> 'organization', p ->> 'person') ~ '[^A-Za-zÀ-ÖØ-öø-ÿ0-9 &''’.,()+!-]' then raise exception 'organization, person: letters, digits and plain signs only' using errcode = '22023'; end if;
    if coalesce(p ->> 'page_url', '') !~ '^https?://[^\s]+$' then raise exception 'page_url: the page of their website that shows the address' using errcode = '22023'; end if;
    if coalesce(p ->> 'person', '') ~ '[0-9@{}<>/:\n]|\.[a-z]{2,}' or char_length(coalesce(p ->> 'person', '')) > 60 then raise exception 'person: a name as their page shows it, or leave it out' using errcode = '22023'; end if;
    if coalesce(p ->> 'opening', '') !~ '^[1-9]$' or (p ->> 'opening')::integer > cardinality(k.openings) then raise exception 'opening: the number of one of the openings of this kind, 1 to %', cardinality(k.openings) using errcode = '22023'; end if;
    v_why := app.outreach_block(p ->> 'email', p ->> 'page_url', p ->> 'organization');
    if v_why is not null then raise exception '%', v_why using errcode = '22023'; end if;
    insert into outreach_contacts (kind, organization, person, role, city, email, page_url, story, opening, added_by)
    values (k.kind, regexp_replace(btrim(p ->> 'organization'), '[{}<>\s]+', ' ', 'g'), nullif(btrim(coalesce(p ->> 'person', '')), ''), nullif(btrim(coalesce(p ->> 'role', '')), ''), nullif(btrim(coalesce(p ->> 'city', '')), ''),
            lower(btrim(p ->> 'email')), btrim(p ->> 'page_url'), case when k.needs_story then p ->> 'story' end, k.openings[(p ->> 'opening')::integer], p_by)
    returning * into c;
    return jsonb_build_object('ok', true, 'id', c.id, 'status', c.status, 'next', 'The site reads the page itself. Nothing is sent before that.');
  end if;
  perform pg_advisory_xact_lock(8015);
  select * into c from outreach_contacts where id = (p ->> 'id')::uuid for update;
  if c.id is null then raise exception 'Not found' using errcode = 'P0002'; end if;
  if v_out = 'published' then
    if v_url is null or v_url !~ '^https?://[^\s]+$' then raise exception 'published_url: the address of the article' using errcode = '22023'; end if;
    update outreach_contacts set status = 'published', published_url = v_url, published_at = coalesce(published_at, now()), note = coalesce(nullif(p ->> 'note', ''), note), updated_at = now() where id = c.id;
  elsif v_out in ('declined', 'close') then
    update notification_outbox o set status = 'skipped', status_reason = 'outreach closed' from outreach_messages m where m.contact_id = c.id and o.id = m.outbox_id and o.status in ('queued', 'delayed');
    update outreach_contacts set status = case v_out when 'close' then 'closed' else 'declined' end, note = coalesce(nullif(p ->> 'note', ''), note), updated_at = now() where id = c.id;
  elsif v_out = 'note' then
    update outreach_contacts set note = nullif(p ->> 'note', ''), updated_at = now() where id = c.id;
  else raise exception 'outcome: published, declined, close or note' using errcode = '22023'; end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  select p_by, 'outreach_' || v_out, 'outreach_contacts', c.id::text, jsonb_build_object('status', c.status), jsonb_build_object('status', x.status, 'published_url', x.published_url) from outreach_contacts x where x.id = c.id;
  return jsonb_build_object('ok', true, 'id', c.id);
end $$;

-- the switch and the wording: an Admin on the page, never an agent
create function app.outreach_settings_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare k outreach_kinds; n outreach_kinds; v_on boolean;
begin
  if not app.user_is_admin(p_by) or exists (select 1 from agent_roles r where r.user_id = p_by) then raise exception 'An Admin does this on the page' using errcode = '42501'; end if;
  if nullif(p ->> 'story', '') is not null then
    update outreach_stories set title = coalesce(nullif(btrim(p ->> 'title'), ''), title), pitch = coalesce(nullif(btrim(p ->> 'pitch'), ''), pitch), article = coalesce(nullif(btrim(p ->> 'article'), ''), article),
           is_active = coalesce((p ->> 'is_active')::boolean, is_active), updated_by = p_by, updated_at = now() where slug = p ->> 'story';
    if not found then raise exception 'Not found' using errcode = 'P0002'; end if;
    return jsonb_build_object('ok', true);
  end if;
  perform pg_advisory_xact_lock(8015);
  select * into k from outreach_kinds where kind = p ->> 'kind' for update;
  if k.kind is null then raise exception 'Not found' using errcode = 'P0002'; end if;
  v_on := coalesce((p ->> 'enabled')::boolean, k.enabled);
  if v_on and not k.enabled and app.company_address() is null then raise exception 'Set our mailing address in Site settings first: every letter must show it' using errcode = '22023'; end if;
  if (p ? 'letter' and p ->> 'letter' !~ '\{\{opening\}\}') or (p ? 'letter' and k.needs_story and p ->> 'letter' !~ '\{\{article\}\}') then
    raise exception 'Keep {{opening}}%in the letter', case when k.needs_story then ' and {{article}} ' else ' ' end using errcode = '22023';
  end if;
  if v_on and coalesce(nullif(p ->> 'daily_max', '')::integer, k.daily_max) + (select coalesce(sum(x.daily_max), 0) from outreach_kinds x where x.enabled and x.kind <> k.kind) > app.outreach_total_max() then
    raise exception 'All kinds together send at most % letters a day: lower this number or another kind''s', app.outreach_total_max() using errcode = '22023';
  end if;
  if k.enabled and not v_on then perform app.outreach_stop(k.kind, null); end if;
  update outreach_kinds set enabled = v_on, enabled_at = case when v_on and not k.enabled then now() else enabled_at end, stopped_reason = case when v_on then null else stopped_reason end,
         daily_max = coalesce(nullif(p ->> 'daily_max', '')::integer, daily_max), subject = coalesce(nullif(btrim(p ->> 'subject'), ''), subject),
         letter = coalesce(nullif(btrim(p ->> 'letter'), ''), letter), follow_up = coalesce(nullif(btrim(p ->> 'follow_up'), ''), follow_up), updated_by = p_by, updated_at = now()
   where kind = k.kind returning * into n;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after) values (p_by, 'outreach_settings', 'outreach_kinds', k.kind, to_jsonb(k), to_jsonb(n));
  return jsonb_build_object('ok', true, 'enabled', n.enabled);
end $$;

-- ---------------------------------------------------------------- wiring
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '8015: the text to change is not in % exactly once: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.api_action(text)'::regprocedure, 'select case p_tool', $n$select case p_tool
    when 'outreach_add' then '{"call":"admin_do","name":"outreach_save","target":"outreach"}'::jsonb
    when 'outreach_record' then '{"call":"admin_do","name":"outreach_save","target":"outreach"}'::jsonb$n$);
select pg_temp.patch_fn('app.api_target(text,jsonb)'::regprocedure, $o$  if p_target = 'vehicle_photo' then$o$, $n$  if p_target = 'outreach' then
    return (select jsonb_build_object('id', c.id, 'organization', c.organization, 'kind', c.kind, 'status', c.status, 'published_url', c.published_url, 'note', c.note) from outreach_contacts c where c.id::text = p ->> 'id');
  end if;
  if p_target = 'vehicle_photo' then$n$);
-- the top layers of the connector's reads and of the door, each found by its name (layers below it differ between databases)
alter function app.api_call(text, text, jsonb, text) rename to api_call_pre8015;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare chk jsonb; k api_keys; v jsonb;
begin
  if p_tool is distinct from 'outreach' then return app.api_call_pre8015(p_hash, p_tool, p_args, p_client); end if;
  chk := app.api_key_check(p_hash, 'admin:read', p_tool, '{}'::jsonb, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  begin
    v := app.outreach_tool(k.user_id);
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client) values (k.id, k.user_id, p_tool, p_tool, '{}'::jsonb, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when '42501' then 403 else 400 end, 'error', sqlerrm);
  end;
  insert into api_calls (key_id, user_id, tool, target, args, ok, client) values (k.id, k.user_id, p_tool, p_tool, '{}'::jsonb, true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v);
end $$;
select pg_temp.patch_fn('app.door(uuid,text,text,text,jsonb)'::regprocedure, $o$  if p_call in ('admin_read', 'va_read', 'ops_read') and p_name = 'web_presence' then$o$, $n$  if (p_call = 'admin_read' and p_name = 'outreach') or (p_call = 'admin_do' and p_name in ('outreach_save', 'outreach_settings_save')) then
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'outreach' then app.outreach_read(p_user) when 'outreach_save' then app.outreach_save(p_user, coalesce(p, '{}'::jsonb)) else app.outreach_settings_save(p_user, coalesce(p, '{}'::jsonb)) end;
  end if;
  if p_call in ('admin_read', 'va_read', 'ops_read') and p_name = 'web_presence' then$n$);

select pg_temp.patch_fn('app.alert_routes()'::regprocedure, $o$'^/admin/marketing/presence$', $o$, $n$'^/admin/marketing/outreach$', '^/admin/marketing/presence$', $n$);

-- an answer to our letter written in Outlook quotes the whole letter, its "Unsubscribe" too. Every other email is read as before
select pg_temp.patch_fn('app.email_no_answer(uuid)'::regprocedure, $o$  v_top := regexp_replace(coalesce(e.body, ''),$o$, $n$  v_top := regexp_replace(case when (app.outreach_of(e.from_address, e.subject)).id is not null then app.email_own_words(e.body) else coalesce(e.body, '') end,$n$);
-- the last look before a letter leaves
select pg_temp.patch_fn('app.outbox_claim(integer,timestamptz)'::regprocedure, $o$  return query select * from app.outbox_claim_pre7315(p_limit, p_now);$o$, $n$  perform app.outreach_claim_check(p_now);   -- 8015
  return query select * from app.outbox_claim_pre7315(p_limit, p_now);$n$);
-- an answer to a letter is never a new lead and gets no automatic answer: the agent reads it
select pg_temp.patch_fn('app.email_lead_capture(jsonb)'::regprocedure, $o$  perform app.email_to_a_person(e.id);$o$, $n$  if e.renter_id is null and e.owner_id is null and (app.outreach_of(v_from, p ->> 'subject')).id is not null then   -- 8015
    if e.id is null then perform app.outreach_reply(v_from, p ->> 'subject', p ->> 'body'); end if;
    return jsonb_build_object('ok', true, 'skipped', 'an answer to outreach', 'quiet', true);
  end if;
  perform app.email_to_a_person(e.id);$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $o$    v_kind := case x.kind when 'r' then 'Renter'$o$, $n$    v_out := null;   -- 8015: an answer to an outreach letter goes to the agent of that kind, with what we wrote
    if x.kind = 'e' then
      select k.agent_role, format(E'\nThis is not a renter unless they ask to rent a car: it answers our outreach letter (%s) to %s, outreach id %s. Our letter was "%s". %s', k.label, c.organization, c.id, (app.outreach_render(c, 1)) ->> 'subject', k.reply_steps)
        into v_role_out, v_out from inbound_emails i cross join lateral app.outreach_of(i.from_address, i.subject) c join outreach_kinds k on k.kind = c.kind join agent_roles ar on ar.role = k.agent_role and ar.enabled and ar.user_id is not null where i.id::text = split_part(x.convo, ':', 2) and c.id is not null;
      if v_out is not null then v_role := v_role_out; end if;
    end if;
    v_kind := case x.kind when 'r' then 'Renter'$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $o$  v_due text;
begin$o$, $n$  v_due text;
  v_out text;
  v_role_out text;
begin$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $o$           || coalesce(E'\nDue within a day: '$o$, $n$           || coalesce(v_out, '')
           || coalesce(E'\nDue within a day: '$n$);

alter function app.server_jobs_due() rename to server_jobs_due_pre8015;
create function app.server_jobs_due() returns jsonb language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select app.server_jobs_due_pre8015() || case when exists (select 1 from outreach_kinds where enabled) and (exists (select 1 from outreach_contacts where status = 'checking' and next_check_at <= now())
      or app.is_business_day((now() at time zone 'America/Toronto')::date) and (now() at time zone 'America/Toronto')::time between time '10:00' and time '16:00')
    then '{"outreach": true}'::jsonb else '{}'::jsonb end $$;

create function public.server_outreach_due() returns jsonb language sql security definer set search_path to 'public', 'app', 'pg_temp' as $$ select app.outreach_checks_due() $$;
create function public.server_outreach_checked(p jsonb) returns text language sql security definer set search_path to 'public', 'app', 'pg_temp' as $$ select app.outreach_checked(p) $$;
create function public.server_outreach_run() returns jsonb language sql security definer set search_path to 'public', 'app', 'pg_temp' as $$ select app.outreach_run() $$;

do $$ declare r record; begin
  for r in select p.oid::regprocedure::text s from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'app' and (p.proname like 'outreach\_%' or p.proname in ('api_call', 'server_jobs_due'))) or (n.nspname = 'public' and p.proname like 'server\_outreach\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.s);
    execute format('grant execute on function %s to service_role', r.s);
  end loop;
end $$;

-- CATALOGUE 8015 START (generated by supabase/seed/gen-catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('outreach_letter', 'partner', '{}'::text[], 'marketing', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', '{{subject_line}}', 'A letter from CarmaCars in Toronto.', 'Working days, in the marketing hours, a few a day', 'Outreach to a newspaper, a blog, a car rental company, a business that owns cars, or a body shop (REQ-1562, migration 8015, app.outreach_run). Sent only when its kind is switched on in Admin > Marketing > Outreach, to an address the business shows on its own website, after the site has read that page. One letter and at most one follow-up; none after an answer.', null, null, '[{"name":"company_address","type":"string","global":true},{"name":"consent_reason","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"message_body","type":"string"},{"name":"subject_line","type":"string"},{"name":"tiktok_url","type":"url","global":true},{"name":"unsubscribe_url","type":"url"}]'::jsonb, 'templates/outreach_letter.html', 'templates/outreach_letter.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 8015 END
update notification_catalogue set over_when = 'never' where code = 'outreach_letter';   -- sent within the hours and the daily limit of its own job
select app.notification_catalogue_refresh();
update public.notification_catalogue set emitted_by = 'app.outreach_run (8015)', priority = 5, consent_rule = 'implied' where code = 'outreach_letter';

-- ---------------------------------------------------------------- the words (rows: an Admin edits them on the page)
insert into public.outreach_stories (slug, title, pitch, article, sources) values
('tow-truck-rights', 'Your rights when a tow truck arrives after a crash in Ontario',
 'It explains what a tow operator must ask and show before hooking up a car, and when a driver can say no.',
$a$Tow trucks often reach a crash before the driver has made a single call. Ontario has rules for that moment, and they are on the driver's side.

Your consent is needed. A tow company needs your permission before it tows your car. If it did not get it, it cannot charge you for the tow. The main exception is a tow ordered by the police or another authorized official.

You choose. You can decide which company tows your car and where it goes. On some highways in the Greater Toronto Area there are restricted tow zones. There you cannot choose the company.

Prices come first. The operator must give you its maximum rates before your car is moved. You also have the right to see an itemized invoice before you are asked to pay, and you can pay by credit card, debit card or cash.

Referrals must be open. If a tow operator sends you to a repair shop or another business it has an interest in, it must tell you so.

Free and prepaid tows are treated differently: the consent and invoice rules do not apply to them.

Before you sign, read where the car is going and take a photo of the form and of the truck. If you are not sure, ask for the address of the yard and write it down.

Disclosure: CarmaCars, which wrote this article, rents cars and also arranges towing and repairs.$a$,
 array['https://www.ontario.ca/page/know-your-rights-when-getting-tow']),
('first-hour-after-a-crash', 'The first hour after a collision in Ontario: what to do, in order',
 'It is a short list readers can keep in the glove box: when to call the police, what to photograph and how soon to tell the insurer.',
$a$Most drivers have no plan for the minutes after a collision. This one is short enough to keep in the glove box.

First, people. Stop, turn on the hazard lights and check everyone. Call 911 if anyone is hurt, or if there is a fire or a danger on the road.

Second, the report. In Ontario a collision must be reported to the police if anyone is injured or if the combined damage is over $5,000. Damage to private, municipal or highway property must be reported too. In Toronto, drivers go to a Collision Reporting Centre. A vehicle that is towed from the scene goes straight to the centre.

Third, the record. Exchange names, licence and plate numbers, and the insurance company and policy number. Take the names of witnesses. Photograph every vehicle from each side, the plates, the road, the signs and the weather.

Fourth, the insurer. Tell your broker, agent or insurer within seven days, or as soon as possible after that, even if you think the other driver was at fault. A late report without a good reason can put a claim at risk.

Do not argue about fault at the roadside. In Ontario, insurers decide it with a set of rules, and the weather does not change the answer.

If you are the driver who was hit, ask your insurer whether a temporary rental vehicle is part of your claim.

Disclosure: CarmaCars, which wrote this article, rents cars, also to drivers whose car is being repaired.$a$,
 array['https://tps.ca/services/collision-reporting/', 'https://www.fsrao.ca/consumers/auto-insurance/protect-yourself/after-accident-understanding-claims-process']),
('before-you-rent-out-your-car', 'Thinking of renting out your car? Ask these questions first',
 'It gives owners a list of questions to ask any company before they let strangers drive their car.',
$a$A parked car costs money every month. Renting it out can bring some of that back, but the details matter more than the idea. These are the questions to ask any company that wants to rent out your car.

Who insures it while a stranger drives it? Do not assume that your personal policy does. Ask whose policy covers the car, get it in writing, and speak to your own insurer before you change anything.

What does it cost when the car is not booked? Some programs charge a monthly fee for insurance or a tracker, rented or not. Ask for every fee, and what share of the rental the company keeps.

Who checks the renters? Ask how licences are checked and who hands over the keys.

How is the condition recorded? Photos at the start and the end of every rental settle most arguments about damage.

When are you paid? Ask for the date, and for a sample of the statement.

How do you leave? Ask about a minimum term and how much notice you must give.

Be careful with anyone who promises you an income. What a car earns depends on how often it is booked.

Disclosure: CarmaCars, which wrote this article, runs a program that rents out cars for their owners.$a$,
 array['https://carmacars.ca/list-your-car']);

insert into public.outreach_kinds (kind, label, sort, agent_role, needs_story, openings, who, reply_steps, subject, letter, follow_up) values
('press', 'Newspapers and blogs', 1, 'growth', true,
 array['We are writing because {{organization}} publishes news for people in or near the Greater Toronto Area.', 'We are writing because {{organization}} writes about cars and driving.', 'We are writing because {{organization}} writes about living in or near the Greater Toronto Area.'],
 'Local newspapers, neighbourhood news sites, and blogs about cars, driving, money or life in the Greater Toronto Area. Use the newsroom, tips or editor address, or a writer who covers driving, traffic, insurance or local business. Never a student paper, a site that sells posts, or a writer''s private page.',
 'You (Growth) answer. Answer only with facts from the article or from a page of our website. Never invent a quote, a figure or a customer, and never name the owner or any person here: our answers come from the company. A question you cannot answer from those, a request for an interview, a photo or payment: hand back to a person, and tell the writer we will come back to them. We never pay for a post. When the article is out, call outreach_record with published and its address.',
 'Free article for {{organization}}: {{story_title}}',
$l${{hello}}

{{opening}}

We are {{brand}}, a car rental company in Toronto. We wrote a short article that your readers may find useful: {{story_title}}. {{story_pitch}}

It is below. You may use all or part of it, free of charge, and edit it as you like. You do not have to link to us. The pages behind each fact are listed under it, so you can check it yourself.

If you would rather write your own story, reply to this email with your questions and we will answer them.

{{brand}}
{{site}}

SUGGESTED ARTICLE

{{story_title}}

{{article}}$l$,
$l${{hello}}

Last week we sent {{organization}} a free article: {{story_title}}. Is it of use to you? If another subject would suit your readers better, tell us which one.

We will not write about this again.

{{brand}}
{{site}}$l$),
('rental_company', 'Car rental companies', 2, 'sales', false,
 array['We are writing because {{organization}} rents out cars in or near the Greater Toronto Area.'],
 'Independent car rental companies in the Greater Toronto Area and nearby, with their own cars and their own website. Never a national chain, a broker or a peer-to-peer host.',
 'Treat them as a rental company, never as a renter: no offer, no booking. Answer their question from our page for rental companies (/partners/rental-companies), and send them to its application form. Promise no number of bookings, no price and no commission figure: those are in the agreement. When they want terms or a call, hand back to a person with the whole story.',
 'Listing some of your cars with {{brand}}',
$l${{hello}}

{{opening}}

We are {{brand}}, a car rental company in Toronto. We also list the cars of other rental companies on our website, next to our own, and take the booking, the agreement and the payment for them.

How it works:
- There is no listing fee. We keep a commission of each rental we book, set in the agreement.
- You send only the cars you choose, and you keep renting them yourself. It is not exclusive.
- You keep your own insurance on your cars.
- You get a statement and a payout every month, and either side can leave with 30 days' notice.

We do not promise a number of bookings. It depends on your cars, your rates and the season.

The details and a short application are here:
{{site}}/partners/rental-companies

Questions are welcome: reply to this email.

{{brand}}$l$,
$l${{hello}}

We wrote to {{organization}} last week about listing some of your cars on our website. There is no listing fee, and you keep your own bookings. If it is of interest, the details are here:
{{site}}/partners/rental-companies

We will not write about this again.

{{brand}}$l$),
('car_owner', 'Car owners (businesses)', 3, 'sales', false,
 array['We are writing because {{organization}} sells cars in or near the Greater Toronto Area.', 'We are writing because {{organization}} leases cars to its customers.', 'We are writing because {{organization}} drives customers in its own cars.', 'We are writing because {{organization}} uses its own cars for its work.'],
 'Businesses in the Greater Toronto Area that own cars which stand still part of the time and that show a business email: small dealers, leasing companies, chauffeur and limousine services, companies with pool cars. Never a private person or a private seller''s ad.',
 'Treat them as a car owner, never as a renter: no rental offer. Answer from our page for owners (/list-your-car) and send them to its short form. Promise no earnings. Say plainly that fees apply when they ask about money. When they want to talk about terms, hand back to a person with the whole story.',
 'Cars at {{organization}} that stand still',
$l${{hello}}

{{opening}}

We are {{brand}}, a car rental company in Toronto. We rent out cars for their owners, businesses included.

What we do: we find the renters, check their licences, hand over the keys and collect the money. Every handover is photographed. You get a statement and a payout every month. There is no minimum term: you can leave with two months' notice.

What it costs: we keep a share of the rental, there is a monthly fee for insurance and for the tracker, booked or not, and a one-time fee to install the tracker. We confirm the fees with you before you sign anything. Earnings depend on bookings, so we do not promise an amount.

How it works, with a short form:
{{site}}/list-your-car

Questions are welcome: reply to this email.

{{brand}}$l$,
$l${{hello}}

We wrote to {{organization}} last week about renting out cars that stand still. If you have one or two in mind, this page explains the steps and the fees:
{{site}}/list-your-car

We will not write about this again.

{{brand}}$l$),
('body_shop', 'Body shops', 4, 'sales', false,
 array['We are writing because {{organization}} repairs cars after a collision.'],
 'Independent body shops and collision repair shops in the Greater Toronto Area with their own website. Never a tow truck company and never a chain''s head office.',
 'Treat them as a referral partner, never as a renter. Answer from our page for body shops (/partners/body-shops) and send them to its sign-up. Do not write a fee amount: the page shows it. Never give insurance advice. When they want other terms or a call, hand back to a person with the whole story.',
 'A rental car for customers of {{organization}}',
$l${{hello}}

{{opening}}

We are {{brand}}, a car rental company in Toronto. Some of your customers need a car while theirs is being repaired. If you send them to us, we look after the rental and you earn a fee on each one that is completed and paid.

- It is free to join. We approve each shop first.
- You get your own link, code and a one-page flyer for the counter.
- We confirm the car and the price with the customer before anything is charged.
- A cancelled or refunded rental earns no fee.

The fee and the sign-up are here:
{{site}}/partners/body-shops

Questions are welcome: reply to this email.

{{brand}}$l$,
$l${{hello}}

We wrote to {{organization}} last week about rental cars for your customers while their own car is being repaired. It is free to join, and the page shows the fee:
{{site}}/partners/body-shops

We will not write about this again.

{{brand}}$l$);
