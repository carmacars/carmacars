-- 7426: the database writes less about nothing, and a page Google met broken is asked again.
-- A. REQ-367: the change log grew 2.85 GB a day against a goal of under 1 GB. The largest part: one implied cookie record for
--    every crawler visit (60,000 to 80,000 a day), each stored again whole in audit_log. The banner now records an implied
--    choice only after a person scrolls, taps or types (CookieBanner.tsx), and the record itself is the log of an implied
--    choice: its insert is not copied. A stated choice (accept, refuse, custom) and every change or deletion still are.
-- B. REQ-367: an API key's "last used" stamp is a stamp, not a change (12,000 audit rows a day).
-- C. REQ-079: a stored 5xx is asked again on the live site as a stored 404 is since 7404, and raises no incident once it answers.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '7404: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ A. implied cookie records are not logged twice
drop trigger if exists audit_cookie_consents on public.cookie_consents;
create trigger audit_cookie_consents after update or delete on public.cookie_consents for each row execute function app.audit_row();
drop trigger if exists audit_cookie_consents_stated on public.cookie_consents;
create trigger audit_cookie_consents_stated after insert on public.cookie_consents for each row when (new.choice <> 'implied') execute function app.audit_row();

-- ================================================================ B. "last used" is a stamp
create or replace function app.audit_quiet_columns() returns text[]
language sql immutable as $$ select array['updated_at', 'snapshot_at', 'last_used_at'] $$;

-- ================================================================ C. stored 404s and 5xx, asked again, the longest unread first
create or replace function app.gsc_missing_paths() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(x.path order by x.inspected_at), '[]'::jsonb)
    from (select path, inspected_at from app.gsc_url_inspection where state ~* '^(not found|server error)' order by inspected_at limit 300) x
$$;
create or replace function app.gsc_live_store(p_ok jsonb, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_gone integer; v_ok integer;
begin
  delete from app.gsc_url_inspection u where u.state ~* '^(not found|server error).*seen by the site check' and coalesce(p_ok, '[]'::jsonb) ? u.path;
  get diagnostics v_gone = row_count;
  update app.gsc_url_inspection u set live_ok_at = p_now where u.state ~* '^(not found|server error)' and coalesce(p_ok, '[]'::jsonb) ? u.path;
  get diagnostics v_ok = row_count;
  return jsonb_build_object('removed', v_gone, 'answering', v_ok);
end $$;
-- the 5xx signal that counts is 6021's (it replaces the one in heal_signals_pre5101)
select pg_temp.patch_fn('app.heal_signals_pre7336(timestamptz)'::regprocedure,
  'or g.last_crawl > p_now - interval ''3 days'')',
  'or g.last_crawl > p_now - interval ''3 days'')
     and (g.live_ok_at is null or g.last_crawl > g.live_ok_at)');
