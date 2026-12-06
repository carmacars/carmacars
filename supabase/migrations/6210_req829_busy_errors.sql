-- REQ-829 (Dec 6): errors the self-heal and the failing jobs showed on Dec 6.
-- 1. The promo job failed every minute from 05:08 UTC (51 failures in 4 h): app.promo_go wrote its social draft as kind 'seasonal',
--    source 'auto', and the daily seasonal draft (or a second promo the same day) already held that slot, so the unique index
--    social_drafts_auto_one_idx (slot_date, kind) where source = 'auto' refused it. The whole job rolled back, so no promo went live.
--    A promo's post is made by the promo, not by the daily writer: it is a 'custom' draft by 'staff' (outside that index), so the
--    daily post and any number of promos on one day sit side by side.
-- 2. The staff lead page (REQ-805, 6100) and every other page that waited on a slow database read ended in "The system was busy
--    and nothing was changed" (the friendly text of a statement timeout). No known fix matched that text, so the only fix tried
--    was a restart, which does not free a slow query. Two known fixes now match it: the database-busy errors of a page, and the
--    pool alerts the heal agent raises (db_pool_busy, db_pool_timeouts). Both use reset_db_connections, which now also cancels
--    queries of the database API that run over 60 s (infra/vps/bin/heal-agent).
-- No applied migration is edited: promo_go is replaced from its own definition, with the two changed words checked first.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception 'REQ-829: the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.promo_go(promo_calendar, timestamptz)'::regprocedure,
  $o$values (app.local_date(p_now), 'seasonal', array['instagram', 'facebook_page'],$o$,
  $n$values (app.local_date(p_now), 'custom', array['instagram', 'facebook_page'],$n$);
select pg_temp.patch_fn('app.promo_go(promo_calendar, timestamptz)'::regprocedure,
  $o$, 'draft', 'auto')$o$,
  $n$, 'draft', 'staff')$n$);

-- 3. Three promos are live now (Toronto Maple Leafs, Raptors and Christmas Market games; their email days were Sep 19, Oct 11 and
--    Nov 2) and none has an email campaign, because the job failed before it could make one. Once the job passes it would email
--    every contact three promos at once, weeks late. A promo whose email day is more than 2 days past is not sent late: no code,
--    reward, post or email. The promos still show on /deals; an Admin can run one by hand by moving its dates.
select pg_temp.patch_fn('app.promo_go(promo_calendar, timestamptz)'::regprocedure,
  $o$if st ->> 'status' <> 'live' then return null; end if;$o$,
  $n$if st ->> 'status' <> 'live' then return null; end if;
  if (st ->> 'email_on')::date < app.local_date(p_now) - 2 then return null; end if;$n$);

update heal_actions set description = 'The heal agent ends database connections idle in a transaction over 10 minutes, and cancels (never ends) a database API query that has run over 60 seconds. A cancelled query is undone whole.'
 where key = 'reset_db_connections';

insert into heal_playbooks (key, title, source, match_key, match_pattern, match_state, action, params, priority, max_attempts, cooldown_minutes, verify_minutes, builtin, learned_from) values
  ('site-error.db-busy', 'Free the database when pages fail because it is busy', 'site_error', null,
   '(system was busy and nothing was changed|database is busy|canceling statement due to statement timeout|acquiring connection|site is busy right now)',
   null, 'reset_db_connections', '{}', 20, 1, 15, 15, true,
   'REQ-829: the staff lead page, slow for REQ-805, failed with "The system was busy" and a restart did not help'),
  ('server.db-pool', 'Free the database when its API pool is nearly full', 'server', '^db_pool_(busy|timeouts)$', null, null, 'reset_db_connections', '{}', 10, 2, 15, 12, true,
   'REQ-561 and REQ-829: a pool full of slow queries refuses every page')
on conflict (key) do nothing;
