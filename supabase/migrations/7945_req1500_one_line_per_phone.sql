-- 7945 (REQ-1500; seen on the first morning of the follow-ups, Jan 1 2027)
-- 1. Two accounts of one person (two emails, one phone) were two lines: the same phone got two follow-ups two hours apart. The list keeps one
--    line per phone now: the line nearest to a sale, with every conversation of both accounts counted. The number of one of our staff, typed in
--    for a customer, joins nobody.
--    An email unsubscribed with one of them stops the other.
-- 2. The list took over 30 seconds on the live database. The lead of a visitor was looked for once for every visit, in all the leads of six
--    months; and the check of an email (marketing_inquiry_ok and the others) ran for every open lead and could run for every account. Both run only
--    for the few they are about.
-- Tests: supabase/tests/99_r50h2_hotfix.sql (REQ-1500, one line per phone)
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text, p_times integer default 1) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> p_times then raise exception '7945: % does not hold the text % times: %', p_fn, p_times, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

-- one person = the same renter, the same email or the same phone, whatever the other one is. near: the keys, and the phone typed in the lead itself
-- (app.convo_person leaves it out when leads with other emails hold it too). It joins and it stops; it is no number to text.
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$  ), who as materialized (
    select c.*, coalesce(l.keys, app.convo_person(c.convo)) as keys, app.chase_rank(c.grp) as rank from cand c left join list l on l.convo = c.convo
  ), whok as materialized (select distinct w.convo, w.keys, w.rank, w.since, k.key from who w cross join lateral unnest(w.keys) k(key)
  ), peer as materialized (   -- everything of the same person: joined on one email or phone, then the rule of app.same_person
$o$,
  $n$  ), staff as materialized (   -- 7945: a number of our staff, typed in for a customer, joins nobody
    select 't:' || app.phone_e164(x.phone) as key
      from users u left join renters r on r.user_id = u.id cross join lateral (values (u.phone), (r.mobile)) x(phone)
     where app.phone_e164(x.phone) is not null and exists (select 1 from user_roles o where o.user_id = u.id and o.role::text in ('admin', 'va', 'field'))
  ), who as materialized (
    select c.*, k.keys, k.keys || n.more as near, app.chase_rank(c.grp) as rank from cand c left join list l on l.convo = c.convo
      cross join lateral (select coalesce(l.keys, app.convo_person(c.convo)) as keys) k
      cross join lateral (select array(select 't:' || app.person_phone(d.phone) from leads d where left(c.convo, 2) = 'l:' and d.id = substr(c.convo, 3)::uuid and app.person_phone(d.phone) is not null
                                       except select f.key from staff f) as more) n
  ), whok as materialized (select distinct w.convo, w.keys, w.rank, w.since, k.key from who w cross join lateral unnest(w.near) k(key) where cardinality(w.keys) > 0   -- one with nothing to write to beats nobody
  ), peer as materialized (   -- everything of the same person: one email or one phone is enough (7945)
$n$);
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$from list l cross join lateral unnest(l.keys) k(key)
                        union all select w.convo, 'w', w.keys,$o$,
  $n$from list l cross join lateral (select unnest(l.keys) union select 't:' || app.person_phone(d.phone) from leads d
                                                                                where l.kind = 'l' and d.id = substr(l.convo, 3)::uuid) k(key)
                        union all select w.convo, 'w', w.keys,$n$);
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$     where app.same_person(a.keys, b.keys)
$o$,
  $n$     where app.same_person(a.keys, b.keys) or left(a.key, 2) = 't:' and a.key not in (select f.key from staff f)
$n$);
-- unsubscribed from our emails with one of the two accounts: the phone of that account gets nothing either (STOP, blocked, turned off in the account
-- and a car from us now already went by the phone)
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$    union select 'e:' || s.email from email_suppressions s where s.lifted_at is null and s.reason <> 'bounce'
$o$,
  $n$    union select 'e:' || s.email from email_suppressions s where s.lifted_at is null and s.reason <> 'bounce'
    union (select 't:' || app.phone_e164(x.phone) from email_suppressions s join (select r.email, r.mobile as phone from renters r union all select l.email, l.phone from leads l) x
      on lower(btrim(x.email)) = s.email where s.lifted_at is null and s.reason <> 'bounce' and app.phone_e164(x.phone) is not null
           except select f.key from staff f)
$n$);
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$where not exists (select 1 from never n where n.key = any (o.keys))
       and (o.rank <= 2 or not exists (select 1 from other n where n.key = any (o.keys)))$o$,
  $n$where not exists (select 1 from never n where n.key = any (o.near))
       and (o.rank <= 2 or not exists (select 1 from other n where n.key = any (o.near)))$n$);
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$where 't:' || t.number = any (o.keys) and (t.opted_out_at$o$,
  $n$where 't:' || t.number = any (o.near) and (t.opted_out_at$n$);

-- the lead of a visitor was looked for once for every visit, in all the leads of six months: now only for a visit that has an email and no account
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$(select l.id from leads l where lower(btrim(l.email)) = lower(btrim(v.known_email)) and$o$,
  $n$(select l.id from leads l where v.renter_id is null and v.known_email is not null and lower(btrim(l.email)) = lower(btrim(v.known_email)) and$n$);
-- offset 0: the few new forms first, the costly checks after
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$      from leads f join leads k on k.id = coalesce(f.merged_into, f.id)
      left join lateral$o$, $n$      from (select x.payload, x.created_at, y.id as lead_id, y.email, y.phone from leads x join leads y on y.id = coalesce(x.merged_into, x.id)
             where app.form_not_sent(x) and y.status in ('new', 'contacted', 'qualified') and y.merged_into is null
               and x.created_at > greatest(app.chase_from(), p_now - interval '10 days') offset 0) f
      cross join lateral (select f.lead_id as id, f.email, f.phone) k
      left join lateral$n$);
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$     where app.form_not_sent(f) and k.status in ('new', 'contacted', 'qualified') and k.merged_into is null
       and f.created_at > greatest(app.chase_from(), p_now - interval '10 days')
       -- the form was sent after all (the phone number box is done when it is filled in)
       and not exists$o$, $n$     -- the form was sent after all (the phone number box is done when it is filled in)
     where not exists$n$);
-- a value, not "exists": the database may answer an "exists" by checking every account first
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$or exists (select 1 from renters r where r.id = v.renter_id and app.marketing_can_email(r.email) and app.marketing_inquiry_ok(lower(btrim(r.email))))$o$,
  $n$or (select app.marketing_can_email(r.email) and app.marketing_inquiry_ok(lower(btrim(r.email))) from renters r where r.id = v.renter_id)$n$);
