-- 7080 (REQ-285, the owner Nov 28: "Have you submitted new sitemap links to the Search Console?"). The gsc workflow submits
-- every sitemap after each deploy and every 3 hours and stores Google's answer per file (app.gsc_sitemap_log, 0124), but the
-- Admin saw only the one /sitemap.xml line of the daily sync. Marketing > SEO, "Google Search Console" (and Sales' read-only
-- copy) now shows what Google reports for the last stored run: the files it holds, the addresses it read, the files with
-- errors or warnings and the files still pending, with the worst files by name.
-- No applied migration is edited: app.gsc_card is wrapped (_pre7080) and adds one value.
set local check_function_bodies = off;

alter function app.gsc_card(boolean, timestamptz) rename to gsc_card_pre7080;
create function app.gsc_card(p_read_only boolean default true, p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.gsc_card_pre7080(p_read_only, p_now) || jsonb_build_object('sitemap_files', (
    select case when count(*) = 0 then null else jsonb_build_object(
      'at', max(l.at), 'files', count(*), 'read', coalesce(sum(l.submitted), 0),
      'errors', count(*) filter (where coalesce(l.errors, 0) > 0), 'warnings', count(*) filter (where coalesce(l.warnings, 0) > 0),
      'pending', count(*) filter (where l.is_pending),
      'problems', coalesce((select jsonb_agg(jsonb_build_object('path', x.path, 'errors', coalesce(x.errors, 0), 'warnings', coalesce(x.warnings, 0), 'pending', coalesce(x.is_pending, false))
                                     order by coalesce(x.errors, 0) desc, coalesce(x.warnings, 0) desc, x.path)
                             from (select * from app.gsc_sitemap_latest y where coalesce(y.errors, 0) > 0 or coalesce(y.warnings, 0) > 0 or y.is_pending
                                    order by coalesce(y.errors, 0) desc, coalesce(y.warnings, 0) desc, y.path limit 10) x), '[]'::jsonb)) end
      from app.gsc_sitemap_latest l))
$$;
revoke all on function app.gsc_card(boolean, timestamptz) from public, anon, authenticated;
grant execute on function app.gsc_card(boolean, timestamptz) to service_role;
revoke all on function app.gsc_card_pre7080(boolean, timestamptz) from public, anon, authenticated;
grant execute on function app.gsc_card_pre7080(boolean, timestamptz) to service_role;
