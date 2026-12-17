-- 5240 (REQ-142; docs/changes/2026-11-28-whatsapp-names.md): the site no longer names the WhatsApp groups
-- by their old names ("CARMA Closers", "CarmaCars Team"). The real names live only in WhatsApp, so the site says
-- "the Team group" (all staff) and "the Sales group". Every function that still builds the old names (the group list of
-- the home page card and the Welcome step, the team group email's group names, the "waiting on" words, the hiring note
-- and its First day step) is replaced by its current definition with the new words; the stored guides, academy
-- lessons and questions and the email subject follow. Applied migrations stay as they are.
-- SCHEMA_MARKER 5240.

-- 1. the functions: their current definition, with the old names replaced (the order matters: the longest phrase first)
do $$
declare
  f record;
  v_def text;
begin
  for f in
    select p.oid
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('app', 'public') and p.prokind = 'f'
       and (p.prosrc like '%CARMA Closers%' or p.prosrc like '%CarmaCars Team%')
  loop
    v_def := pg_get_functiondef(f.oid);
    v_def := replace(v_def, 'WhatsApp %s group confirmation', 'WhatsApp %s confirmation');
    v_def := replace(v_def, 'the CarmaCars Team WhatsApp group', 'the Team group on WhatsApp');
    v_def := replace(v_def, 'CARMA Closers', 'Sales group');
    v_def := replace(v_def, 'CarmaCars Team', 'Team group');
    execute v_def;
  end loop;
end $$;

-- 2. the email subject (the template files changed with the release: emails/src/emails/staff_team_group.mjs)
update notification_catalogue set subject = replace(subject, 'join the {{group_name}} WhatsApp group', 'join the {{group_name}} on WhatsApp')
 where code = 'staff_team_group' and subject like '%{{group_name}} WhatsApp group%';

-- 3. the guides (the draft and the published copy; the same phrases as docs/guides/content) and the academy
create function pg_temp.wa_names(p text) returns text language sql immutable as $f$
  select replace(replace(replace(replace(replace(replace(replace(p,
    'The CarmaCars Team and Sales WhatsApp groups and the chats in the portal', 'The Team group, the Sales group and the chats in the portal'),
    'the CarmaCars Team and Sales WhatsApp groups', 'the Team group and the Sales group on WhatsApp'),
    'the CarmaCars Team WhatsApp group', 'the Team group on WhatsApp'),
    '(Sales: CARMA Closers and the CarmaCars Team; everyone else the Team group)', '(Sales: the Sales group and the Team group; everyone else the Team group)'),
    'the CarmaCars Team group, and for Sales the CARMA Closers group too', 'the Team group, and for Sales the Sales group too'),
    'the Sales group (CARMA Closers)', 'the Sales group'),
    'CARMA Closers', 'Sales group')
$f$;
create function pg_temp.wa_names2(p text) returns text language sql immutable as $f$
  select replace(pg_temp.wa_names(p), 'CarmaCars Team', 'Team group')
$f$;

update guide_sections set
  body_md = pg_temp.wa_names2(body_md),
  published_md = pg_temp.wa_names2(published_md),
  published_html = pg_temp.wa_names2(published_html),
  suggestion_md = pg_temp.wa_names2(suggestion_md)
 where coalesce(body_md, '') || coalesce(published_md, '') || coalesce(published_html, '') || coalesce(suggestion_md, '') ~ '(CARMA Closers|CarmaCars Team)';

update academy_lessons set scenes = pg_temp.wa_names2(scenes::text)::jsonb
 where scenes::text ~ '(CARMA Closers|CarmaCars Team)';

update academy_questions set
  prompt = pg_temp.wa_names2(prompt),
  explain = pg_temp.wa_names2(explain),
  options = pg_temp.wa_names2(options::text)::jsonb
 where prompt || explain || options::text ~ '(CARMA Closers|CarmaCars Team)';
