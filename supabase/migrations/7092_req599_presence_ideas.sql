-- 7092 (REQ-599, the owner's reels; Dec 5 review docs/changes/2026-12-05-reels-review.md): the two reel ideas the review
-- accepted for the backlink and web presence job (REQ-665, 5825) and left to build.
--   1. DgdKLNQuBQ3 and DfN_Zw2iQtY (be listed where AI search reads): the work list gains the AI visibility listings not in
--      it yet: a Wikidata item and a Crunchbase profile (Google Business, Bing Places, Apple Business Connect, Yelp,
--      Trustpilot and the directories are there since 5825). Each needs the owner's own sign-in.
--   2. DgVC5Uoougw (competitor backlink gap): a "Competitor backlink gap" ask for Sales. The weekly job opens it again on
--      its first run of each month (live or declined back to the work list), so the step runs once a month.
-- Nothing is posted to another site by the job: people do the steps and record the outcome (Marketing > Web presence).
-- No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7092: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into web_presence_targets (name, kind, url, steps, owner_step) values
  ('Wikidata item', 'profile', 'https://www.wikidata.org/', 'AI visibility: create the CarmaCars item (instance of: car rental company) with the official website, the address and the founding year, each with a source; AI answers read Wikidata.', true),
  ('Crunchbase profile', 'profile', 'https://www.crunchbase.com/', 'AI visibility: claim or create the CarmaCars company profile with the website, a short description and the location.', true),
  ('Competitor backlink gap', 'backlink', null, 'Once a month: put two competitors'' sites in a free backlink checker, keep the sites that link to them and not to carmacars.ca, ask the 10 easiest to link to us, and record each link made here.', false)
on conflict do nothing;

select pg_temp.patch_fn('app.job_web_presence(timestamptz)'::regprocedure,
  '  -- a backlink ask for each active partner and referral partner',
  '  -- 7092 (REQ-599): the monthly competitor backlink gap goes back on the work list on the first run of each month
  if not exists (select 1 from web_presence_runs where week_of >= date_trunc(''month'', v_week)::date) then
    update web_presence_targets set status = ''todo'' where name = ''Competitor backlink gap'' and kind = ''backlink'' and source = ''list'' and status in (''live'', ''declined'');
  end if;
  -- a backlink ask for each active partner and referral partner');
