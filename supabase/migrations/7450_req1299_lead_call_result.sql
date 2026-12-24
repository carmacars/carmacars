-- REQ-1299: the result of a sales call in one step, with the next follow-up, and Next lead that starts with the follow-ups due.
--
--   lead_log_call {lead, result, note, follow_up}   (ops_do, va_do)
--     result: answered | no_answer | left_message | wrong_number | not_interested. The result and the note are one note on the
--     lead (app.lead_contact: the same claim and hold rules as a note). Not interested closes the lead as lost. follow_up is the
--     time to call back: one per lead, a reminder for the person who set it. It does not hold the lead for them.
--   lead_next {type, after}: a follow-up of this person that is due comes first, then the pool as before, without the leads
--     this person already set a later follow-up on and without `after` (the lead they just finished).
--   sales_dashboard gives follow_ups (the person's own, soonest first) and leads_open (false: onboarding or the academy is not
--     done, so no lead shows). sales_lead gives follow_up.
-- A due follow-up on a lead the person claimed before skips the wait between two new claims (it is not a new lead); on a lead
-- they never claimed the wait stays. The most leads a person may hold stays.
-- No new door layer (7380): the name goes into the door that has the other lead calls.

create table if not exists lead_follow_ups (
  lead_id uuid primary key references leads (id) on delete cascade,
  by_user uuid not null references users (id) on delete cascade,
  due_at timestamptz not null,
  note text check (length(note) <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists lead_follow_ups_by_user_idx on lead_follow_ups (by_user, due_at);
alter table lead_follow_ups enable row level security;
revoke all on table lead_follow_ups from public, anon, authenticated;
grant all on table lead_follow_ups to service_role;
create policy admin_all on lead_follow_ups for select to authenticated using (app.is_admin());
create trigger audit_lead_follow_ups after insert or update or delete on lead_follow_ups for each row execute function app.audit_row();
comment on table lead_follow_ups is 'REQ-1299: when a salesperson said they call a lead back. One per lead; a reminder, not a claim.';

-- ================================================================ the person's own follow-ups
create or replace function app.my_lead_follow_ups(p_by uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('lead', x.id, 'name', x.name, 'due_at', x.due_at, 'due', x.due_at <= now(), 'note', x.note) order by x.due_at), '[]'::jsonb)
    from (select l.id, coalesce(nullif(btrim(l.name), ''), l.email, 'Lead') as name, f.due_at, f.note
            from lead_follow_ups f join leads l on l.id = f.lead_id
           where f.by_user = p_by and l.handled_at is null and l.status in ('new', 'contacted', 'qualified') and coalesce(l.sales_outcome, '') not in ('won', 'lost')
             and (l.admin_assigned_at is null or l.assigned_to is null or l.assigned_to = p_by)
             and not exists (select 1 from lead_claims c where c.lead_id = l.id and c.expires_at > now() and c.claimed_by <> p_by)
             and app.sl_sees(p_by, l)
           order by f.due_at limit 20) x
$$;

-- ================================================================ the result of a call
create or replace function app.lead_log_call(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  l leads;
  v_r text := p ->> 'result';
  v_note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
  v_due timestamptz := nullif(btrim(coalesce(p ->> 'follow_up', '')), '')::timestamptz;
  v_label text;
  v_out jsonb;
begin
  v_label := case v_r when 'answered' then 'They answered' when 'no_answer' then 'No answer' when 'left_message' then 'Left a message'
                      when 'wrong_number' then 'Wrong number' when 'not_interested' then 'Not interested' end;
  if v_label is null then raise exception 'Choose how the call went' using errcode = '22023'; end if;
  if v_note is not null and length(v_note) > 900 then raise exception 'Keep the note under 900 characters' using errcode = '22023'; end if;
  if v_r = 'not_interested' then v_due := null; end if;
  if v_due is not null and (v_due < now() - interval '5 minutes' or v_due > now() + interval '180 days') then
    raise exception 'Choose a follow-up time from now to 180 days ahead' using errcode = '22023';
  end if;
  l := app.sl_lead_for(p_by, (p ->> 'lead')::uuid, true);
  if l.handled_at is not null or l.status in ('converted', 'closed', 'spam') then raise exception 'This lead is closed. Press Open again first.' using errcode = '23514'; end if;
  v_out := app.lead_contact(p_by, jsonb_build_object('lead', l.id, 'channel', 'note', 'note', v_label || coalesce('. ' || v_note, '')));
  if v_due is null then
    delete from lead_follow_ups where lead_id = l.id;
  else
    insert into lead_follow_ups (lead_id, by_user, due_at, note) values (l.id, p_by, v_due, v_note)
    on conflict (lead_id) do update set by_user = excluded.by_user, due_at = excluded.due_at, note = excluded.note, created_at = now();
  end if;
  if v_r = 'not_interested' then
    perform app.lead_outcome(p_by, jsonb_build_object('lead', l.id, 'outcome', 'lost', 'reason', left('Not interested' || coalesce(': ' || v_note, ''), 300)));
  end if;
  return v_out || jsonb_build_object('result', v_r, 'follow_up', v_due);
end $$;

-- ================================================================ Next lead: the follow-ups due first
create or replace function app.lead_next(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_id uuid;
  v_after uuid := nullif(p ->> 'after', '')::uuid;
  v_type text := nullif(p ->> 'type', '');
begin
  if app.is_lead_generator(p_by) and not app.user_is_admin(p_by) then
    raise exception 'Lead generators find owners; the closers call them. Add the owners you find on My owner leads.' using errcode = '42501';
  end if;
  if app.sl_may(p_by) then
    perform app.sl_expire();
    for v_id in select (x ->> 'lead')::uuid from jsonb_array_elements(app.my_lead_follow_ups(p_by)) x where (x ->> 'due')::boolean loop
      continue when v_id = v_after or (v_type is not null and not exists (select 1 from leads l where l.id = v_id and app.sl_type(l) = v_type));
      begin
        perform app.lead_claim(p_by, jsonb_build_object('lead', v_id));
        return jsonb_build_object('lead', v_id, 'claim', app.sl_claim_json(v_id, p_by), 'follow_up', true);
      exception when sqlstate '23514' then null;   -- held by someone, or at the most leads: the pool below says which
      end;
    end loop;
  end if;
  return app.lead_next_pre5134(p_by, p);
end $$;

-- the pool of Next lead: not the lead just finished, not one this person calls back later
create or replace function app.lead_next_pre5134(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_id uuid;
  v_type text := nullif(p ->> 'type', '');
  v_after uuid := nullif(p ->> 'after', '')::uuid;
begin
  if not app.sl_may(p_by) then raise exception 'Leads are for Admins, Sales and customer service' using errcode = '42501'; end if;
  perform app.sl_expire();
  if v_type is not null and v_type not in ('renter', 'owner', 'partner') then raise exception 'Unknown lead type %', v_type using errcode = '22023'; end if;
  for v_id in select x.id from app.sl_open_pool(p_by, v_type) x
               where x.id is distinct from v_after
                 and not exists (select 1 from lead_follow_ups f where f.lead_id = x.id and f.by_user = p_by and f.due_at > now())
               limit 20 loop
    begin
      perform app.lead_claim(p_by, jsonb_build_object('lead', v_id));
      return jsonb_build_object('lead', v_id, 'claim', app.sl_claim_json(v_id, p_by));
    exception when sqlstate '23514' then
      if (select count(*) from lead_claims x where x.claimed_by = p_by and x.expires_at > now()) >= app.sl_cap_n(p_by) then raise; end if;
    end;
  end loop;
  return jsonb_build_object('lead', null);
end $$;

-- ================================================================ in place: the claim pace, the reads and the door
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '7450: the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.lead_claims_paced()'::regprocedure,
  $q$  v_next := app.sl_next_claim_at(new.claimed_by);$q$,
  $q$  if exists (select 1 from lead_follow_ups f where f.lead_id = new.lead_id and f.by_user = new.claimed_by and f.due_at <= now())
     and exists (select 1 from lead_claim_log g where g.lead_id = new.lead_id and g.user_id = new.claimed_by and g.action = 'claim') then return new; end if;  -- 7450: a follow-up due on a lead they had before is not a new lead
  v_next := app.sl_next_claim_at(new.claimed_by);$q$);
select pg_temp.patch_fn('app.sales_dashboard(uuid, jsonb)'::regprocedure,
  $q$jsonb_build_object('max_active', app.sl_cap_n(p_by),$q$,
  $q$jsonb_build_object('follow_ups', app.my_lead_follow_ups(p_by), 'max_active', app.sl_cap_n(p_by),$q$);
-- a Sales or customer service person still in training gets leads_open false, so the page can say why (it was an error page)
select pg_temp.patch_fn('app.sales_dashboard(uuid, jsonb)'::regprocedure,
  $q$declare v jsonb := app.sales_dashboard_pre1152(p_by, p);
begin$q$,
  $q$declare v jsonb;
begin
  if not coalesce(app.user_is_admin(p_by), false) and (app.user_va_has(p_by, 'sales') or app.user_va_has(p_by, 'cs')) and not app.staff_leads_ok(p_by) then
    return jsonb_build_object('leads_open', false);
  end if;
  v := app.sales_dashboard_pre1152(p_by, p);$q$);
select pg_temp.patch_fn('app.sales_lead(uuid, jsonb)'::regprocedure,
  $q$jsonb_build_object('owner_steps',$q$,
  $q$jsonb_build_object('follow_up', (select jsonb_build_object('due_at', f.due_at, 'note', f.note, 'by', app.sl_name(f.by_user), 'mine', f.by_user = p_by) from lead_follow_ups f where f.lead_id = (v ->> 'id')::uuid), 'owner_steps',$q$);
do $$
declare
  f regprocedure;
begin
  select p.oid::regprocedure into strict f from pg_proc p
   where p.pronamespace = 'app'::regnamespace and p.proname like 'door%' and position($q$when 'lead_contact' then app.lead_contact(p_user, p)$q$ in p.prosrc) > 0;
  perform pg_temp.patch_fn(f, $q$'lead_contact', 'lead_outcome'$q$, $q$'lead_contact', 'lead_log_call', 'lead_outcome'$q$);
  perform pg_temp.patch_fn(f, $q$when 'lead_contact' then app.lead_contact(p_user, p)$q$, $q$when 'lead_contact' then app.lead_contact(p_user, p)
      when 'lead_log_call' then app.lead_log_call(p_user, p)$q$);
end $$;

revoke all on function app.my_lead_follow_ups(uuid), app.lead_log_call(uuid, jsonb), app.lead_next(uuid, jsonb), app.lead_next_pre5134(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.my_lead_follow_ups(uuid), app.lead_log_call(uuid, jsonb), app.lead_next(uuid, jsonb), app.lead_next_pre5134(uuid, jsonb) to service_role;
