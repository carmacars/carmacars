-- 6442 (REQ-924; owner Dec 9 2026): "When an owner applications happens, the approval should include setting their insurance
-- rate and their revenue split and the commission for any applicable salespeople."
-- The insurance fee and the revenue split are in every approval already (the terms of each car). The salesperson's commission was
-- decided on another page (owner_recruit_requests, 0340). Now the approval decides it too:
--   * app.application_approve_plan adds recruit: {staff_name, request} when a salesperson brought the owner in (owners.recruited_by);
--     request is the pending commission request (its words, kind and numbers), or null.
--   * app.application_approve needs commission: {decision: approve | decline, kind?, amount_cents?, rate_bps?, base?, months?,
--     while_enrolled?, note?} while a request is pending (the numbers are the changed terms; none: as asked), refuses without it,
--     and decides the request (app.owner_recruit_decide, 0340) in the same transaction once the application is approved.
-- A salesperson who asked for nothing earns nothing (the owner's rule of Nov 1: Sales must request a flat rate or a percent).
-- No applied migration is edited: both functions are wrapped. SCHEMA_MARKER 6442.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

alter function app.application_approve_plan(uuid, jsonb) rename to application_approve_plan_pre6442;
create function app.application_approve_plan(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.application_approve_plan_pre6442(p_by, p);
  a owner_applications;
  o owners;
  r owner_recruit_requests;
begin
  select * into a from owner_applications where id = nullif(p ->> 'id', '')::uuid;
  if a.id is null then return v; end if;
  select * into o from owners where id = a.owner_id;
  if o.recruited_by is null then return v; end if;
  select * into r from owner_recruit_requests where owner_id = o.id and status = 'pending' order by created_at desc limit 1;
  return v || jsonb_build_object('recruit', jsonb_build_object('staff_name', app.sl_name(o.recruited_by), 'request', app.owner_recruit_request_json(r)));
end $$;
select pg_temp.copy_grants('app.application_approve_plan(uuid, jsonb)'::regprocedure, 'app.application_approve_plan_pre6442(uuid, jsonb)'::regprocedure);

alter function app.application_approve(uuid, jsonb) rename to application_approve_pre6442;
create function app.application_approve(p_admin uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a owner_applications;
  r owner_recruit_requests;
  c jsonb := p -> 'commission';
  v_out jsonb;
begin
  select * into a from owner_applications where id = nullif(p ->> 'id', '')::uuid;
  if a.id is not null and a.status not in ('approved', 'declined') then
    select r2.* into r from owner_recruit_requests r2 join owners o on o.id = r2.owner_id
     where r2.owner_id = a.owner_id and r2.status = 'pending' and o.recruited_by is not null order by r2.created_at desc limit 1;
    if r.id is not null and (c is null or jsonb_typeof(c) <> 'object' or c ->> 'decision' not in ('approve', 'decline')) then
      raise exception 'Decide the salesperson''s commission first: approve it, change it or decline it' using errcode = '22023';
    end if;
  end if;
  v_out := app.application_approve_pre6442(p_admin, p - 'commission');
  if r.id is not null and v_out ->> 'status' = 'approved' then
    perform app.owner_recruit_decide(p_admin, (c - 'id') || jsonb_build_object('id', r.id));
  end if;
  return v_out;
end $$;
select pg_temp.copy_grants('app.application_approve(uuid, jsonb)'::regprocedure, 'app.application_approve_pre6442(uuid, jsonb)'::regprocedure);

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any (array['application_approve_plan_pre6442', 'application_approve_pre6442'])
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
