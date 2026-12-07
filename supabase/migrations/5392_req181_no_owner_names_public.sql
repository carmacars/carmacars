-- REQ-181 (Nov 29), the owner: "Remove my name from the public website page. It shouldn't be anywhere public at all.
-- That's unacceptable." The owners are the Admin accounts and the company's officers (program_settings). Three public
-- surfaces still showed a name:
--   1. public.site_facts() (anonymous, read by every public page and the website chat's facts) returned
--      privacy_officer_name. The privacy policy stopped printing it in e10971bd; the key itself goes now.
--   2. public.chat_poll() told the visitor the first name of the person who took the chat ("<name> from CarmaCars is
--      here"). An Admin who takes a chat is shown as "A team member" (the widget's text when agent is null).
--   3. A guide's byline (articles.author_name, set in Admin > SEO): an owner's name as author is left out, so the page
--      says "By the CarmaCars team" and the Article JSON-LD names the business.
--   4. The emails and texts to renters, owners, leads and insurers name the staff member who sent them (staff_name,
--      sender_name, agent, field_staff_name). When that is an owner, the notice says "Our team" instead.
-- Started from the live definitions (pg_get_functiondef on a database built from every migration).

create or replace function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '5392: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $f$;

-- ================================================================ the owners' names (one place)
-- The lower-case full names and first names of the company's officers, and of the Admin accounts with their greeting
-- names. An Admin's first name that another (non-Admin) staff member also has is left out: notices name that staff
-- member by it, and it does not point to the owner.
create or replace function app.owner_names() returns text[]
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(array_agg(distinct w) filter (where w <> ''), '{}'::text[]) from (
    select lower(btrim(x)) w from users u join user_roles r on r.user_id = u.id and r.role = 'admin',
      lateral (values (u.full_name), (split_part(btrim(coalesce(u.full_name, '')), ' ', 1)), (u.greeting_name)) v(x)
     where not exists (select 1 from users o join user_roles ro on ro.user_id = o.id and ro.role in ('va', 'field')
                        where o.id <> u.id and not exists (select 1 from user_roles ra where ra.user_id = o.id and ra.role = 'admin')
                          and lower(split_part(btrim(coalesce(o.full_name, '')), ' ', 1)) = lower(btrim(x)))
    union all
    select lower(btrim(x)) from (select (app.settings()).*) s,
      lateral (values (s.signing_officer_name), (split_part(btrim(coalesce(s.signing_officer_name, '')), ' ', 1)),
                      (s.privacy_officer_name), (split_part(btrim(coalesce(s.privacy_officer_name, '')), ' ', 1))) v(x)
  ) t where w is not null
$$;
revoke all on function app.owner_names() from public, anon, authenticated;
grant execute on function app.owner_names() to service_role;

-- ================================================================ 1. site_facts without the privacy officer's name
select pg_temp.patch_fn('app.public_site_facts()'::regprocedure,
  $o$    'privacy_officer_name', s.privacy_officer_name,
$o$, $n$    'privacy_officer_name', null,   -- REQ-181 (5392): never a name on a public page
$n$);
delete from app.public_read_cache where key = 'site_facts';

-- ================================================================ 2. the website chat: no owner's name
select pg_temp.patch_fn('app.chat_poll(text,bigint)'::regprocedure,
  $o$'agent', case when c.status = 'human' then (select split_part(u.full_name, ' ', 1) from users u where u.id = c.assigned_to) end,$o$,
  $n$'agent', case when c.status = 'human' and not exists (select 1 from user_roles r where r.user_id = c.assigned_to and r.role = 'admin') then (select split_part(u.full_name, ' ', 1) from users u where u.id = c.assigned_to) end,$n$);

-- ================================================================ 3. guides: no owner as author
select pg_temp.patch_fn('app.public_article(text)'::regprocedure,
  $o$'author_name', a.author_name,$o$,
  $n$'author_name', case when lower(btrim(coalesce(a.author_name, ''))) = any (app.owner_names()) or lower(split_part(btrim(coalesce(a.author_name, '')), ' ', 1)) = any (app.owner_names()) then null else a.author_name end,$n$);

-- ================================================================ 4. emails and texts to non-staff: no owner's name
create or replace function app.outbox_no_owner_names() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare k text; v_names text[];
begin
  if new.audience like 'staff%' or new.payload is null then return new; end if;
  if not (new.payload ?| array['staff_name', 'sender_name', 'agent', 'field_staff_name']) then return new; end if;
  v_names := app.owner_names();
  foreach k in array array['staff_name', 'sender_name', 'agent', 'field_staff_name'] loop
    if lower(btrim(coalesce(new.payload ->> k, ''))) = any (v_names) then new.payload := new.payload || jsonb_build_object(k, 'Our team'); end if;
  end loop;
  return new;
end $$;
revoke all on function app.outbox_no_owner_names() from public, anon, authenticated;
grant execute on function app.outbox_no_owner_names() to service_role;
drop trigger if exists a_outbox_no_owner_names on notification_outbox;
create trigger a_outbox_no_owner_names before insert on notification_outbox for each row execute function app.outbox_no_owner_names();
