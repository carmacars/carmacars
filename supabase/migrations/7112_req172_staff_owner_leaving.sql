-- 7112 (REQ-172): customer service and fleet see an owner's exit notices and buyout requests on the staff owner page.
-- The rule: "the owner agreement, the owner portal (ask for the car back or a buyout) and Admin show these terms", and
-- every Admin upgrade goes to each relevant staff portal. Customer service and fleet already give an exit notice or ask
-- for a buyout for the owner (5322: app.give_exit_notice, app.owner_buyout_request) and read one car's buyouts, but the
-- owner's list (owner_leaving) was Admin only, so the staff owner page showed nothing. Now owner_leaving is read by an
-- Admin, customer service and fleet, through one function (app.owner_leaving_json). Answering a buyout stays an Admin's
-- (owner_buyout_decide). No applied migration is edited.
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

-- the owner's exit terms, exit notices and buyout requests (the read of 5322, moved here unchanged)
create function app.owner_leaving_json(p_user uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_owner text := coalesce(p ->> 'owner_id', p ->> 'owner');
begin
  if not (app.user_is_admin(p_user) or app.user_va_has(p_user, 'cs', 'fleet')) then raise exception 'Not permitted' using errcode = '42501'; end if;
  return jsonb_build_object('terms', app.owner_exit_terms() || jsonb_build_object('exit_notice', app.exit_notice_rule(nullif(v_owner, '')::uuid)),
    'exits', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'vehicle_id', e.vehicle_id, 'vehicle_name', app.vehicle_name(e.vehicle_id),
                'status', e.status, 'notice_received_at', e.notice_received_at, 'notice_ends_on', e.notice_ends_on, 'exit_date', e.exit_date,
                'months_on_fleet_policy', e.months_on_fleet_policy, 'retransfer_fees_paid_by', e.retransfer_fees_paid_by) order by e.created_at desc), '[]'::jsonb)
                from vehicle_exits e join vehicles v on v.id = e.vehicle_id
               where v.owner_id::text = v_owner and e.status in ('notice', 'exited')),
    'buyouts', (select coalesce(jsonb_agg(app.buyout_row(b) order by b.created_at desc), '[]'::jsonb)
                  from vehicle_buyouts b join vehicles v on v.id = b.vehicle_id where v.owner_id::text = v_owner));
end $$;
revoke all on function app.owner_leaving_json(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.owner_leaving_json(uuid, jsonb) to service_role;

-- the door gains a branch in place (no new wrapper: each wrapper is a stack frame, and the assistant's Confirm runs the
-- door inside the door; 369 frames passed the 2 MB stack limit, fresh-eyes review Dec 13)
create function pg_temp.door_add(p_branch text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception 'app.door does not start with begin: add the branch by hand'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || p_branch);
end $f$;
select pg_temp.door_add($b$  if p_call in ('admin_read', 'ops_read', 'va_read') and p_name = 'owner_leaving' then
    perform app.door_begin(p_user, p_aal);
    return app.owner_leaving_json(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
$b$);
