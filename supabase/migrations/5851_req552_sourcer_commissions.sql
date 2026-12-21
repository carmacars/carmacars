-- 5851 (REQ-552, REQ-627): what 5674 and 5676 leave open. No applied migration is edited; each function is patched from
-- its live definition or wrapped.
--   1. Past rentals: once an Admin sets the insurer on a partner and that insurer has past rentals with no partner and no
--      referrer, an Admin To do (referral_partner_past) opens; "Attribute past rentals" closes it (referral_partner_past_todo,
--      called by referral_partner_save and referral_partner_attribute_past).
--   2. The partner's page gives an Admin the past rentals to review (past) and the sourcer's rows (sourced). Finance reads
--      the partner pages too (1061): the sourcer's commission (rows and sourced_by_cents) is for an Admin only.
--   3. my_sourced_partners: each row has its date; the total leaves out cancelled, no_show, expired and declined rentals.
--   4. ops_read insurer_rental: the rental's referral partner, and for an Admin the partners to change it to.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5851: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. the past-rentals To do
create function app.referral_partner_past_todo(p_partner uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  pr referral_partners;
  n integer;
begin
  select * into pr from referral_partners where id = p_partner;
  n := coalesce(array_length(app.referral_partner_past_ids(p_partner), 1), 0);
  if pr.id is not null and pr.status in ('active', 'paused') and n > 0 then
    insert into tasks (queue, task_type, title, detail, priority, status, related_table, related_id, dedupe_key)
    values ('admin', 'referral_partner_past', format('Review %s past insurer %s for %s', n, case when n = 1 then 'rental' else 'rentals' end, pr.business_name),
            format('%s past %s billed to %s %s no referral partner. Open the partner, check the list, then Attribute past rentals to tie them to %s.',
                   n, case when n = 1 then 'rental' else 'rentals' end, (select i.name from insurers i where i.id = pr.insurer_id), case when n = 1 then 'has' else 'have' end, pr.business_name),
            'normal', 'open', 'referral_partners', pr.id, 'referral_partner_past:' || pr.id)
    on conflict (dedupe_key) where dedupe_key is not null and status in ('open', 'in_progress', 'waiting') do update set title = excluded.title, detail = excluded.detail;
  else
    update tasks set status = 'done', completed_at = now(), completion_note = 'No past rental of the insurer is left without a partner.'
     where dedupe_key = 'referral_partner_past:' || p_partner and status in ('open', 'in_progress', 'waiting');
  end if;
end $$;

revoke all on function app.referral_partner_past_todo(uuid) from public, anon, authenticated;
grant execute on function app.referral_partner_past_todo(uuid) to service_role;

select pg_temp.patch_fn('app.referral_partner_save(uuid, jsonb)'::regprocedure,
  E'jsonb_build_object(''insurer_id'', v_ins));\n    end if;\n  end if;',
  E'jsonb_build_object(''insurer_id'', v_ins));\n    end if;\n    perform app.referral_partner_past_todo(v_id);\n  end if;');
select pg_temp.patch_fn('app.referral_partner_attribute_past(uuid, jsonb)'::regprocedure,
  $o$jsonb_build_object('bookings', v_nums));$o$,
  $n$jsonb_build_object('bookings', v_nums));
  perform app.referral_partner_past_todo(pr.id);$n$);

-- ================================================================ 2. the partner pages: the sourcer's commission for an Admin only
select pg_temp.patch_fn('app.referral_partner_detail(uuid, jsonb)'::regprocedure,
  $o$  return v || jsonb_build_object('past_count', coalesce(array_length(app.referral_partner_past_ids((p ->> 'id')::uuid), 1), 0));$o$,
  $n$  if not app.user_is_admin(p_by) then
    return jsonb_set(v, '{partner}', (v -> 'partner') - 'sourced_by_cents') || jsonb_build_object('sourced', null);
  end if;
  return v || jsonb_build_object('past_count', coalesce(array_length(app.referral_partner_past_ids((p ->> 'id')::uuid), 1), 0),
    'past', coalesce((select jsonb_agg(jsonb_build_object('booking_number', b.booking_number, 'date', app.local_date(b.pickup_at), 'claim_number', b.insurer_claim_number) order by b.pickup_at)
                        from bookings b where b.id = any (app.referral_partner_past_ids((p ->> 'id')::uuid))), '[]'::jsonb),
    'sourced', (select x -> 'rows' from referral_partners pr, jsonb_array_elements(app.my_sourced_partners(pr.sourced_by) -> 'partners') x
                 where pr.id = (p ->> 'id')::uuid and pr.sourced_by is not null and x ->> 'id' = pr.id::text));$n$);
select pg_temp.patch_fn('app.referral_partners_read(uuid, jsonb)'::regprocedure,
  E'begin\n  return jsonb_set(v, ''{settings,insurers}''',
  E'begin\n  if not app.user_is_admin(p_by) then\n    v := jsonb_set(v, ''{partners}'', coalesce((select jsonb_agg(x - ''sourced_by_cents'' order by o) from jsonb_array_elements(v -> ''partners'') with ordinality t(x, o)), ''[]''::jsonb));\n  end if;\n  return jsonb_set(v, ''{settings,insurers}''');

-- ================================================================ 3. the sourcer's list
select pg_temp.patch_fn('app.my_sourced_partners(uuid, jsonb)'::regprocedure,
  $o$'month', to_char(app.local_date(coalesce(b.checked_in_at, b.pickup_at)), 'FMMon YYYY'), 'booking_status', b.status,$o$,
  $n$'month', to_char(app.local_date(coalesce(b.checked_in_at, b.pickup_at)), 'FMMon YYYY'), 'date', app.local_date(coalesce(b.checked_in_at, b.pickup_at)), 'booking_status', b.status,$n$);
select pg_temp.patch_fn('app.my_sourced_partners(uuid, jsonb)'::regprocedure,
  $o$where b.referral_partner_id = pr.id)) order by pr.business_name)$o$,
  $n$where b.referral_partner_id = pr.id and b.status not in ('cancelled', 'no_show', 'expired', 'declined'))) order by pr.business_name)$n$);

-- ================================================================ 4. the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5851;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb;
  v_partner uuid;
  v_name text;
begin
  if p_call = 'ops_read' and p_name = 'insurer_rental' then
    -- the rental's referral partner; an Admin also gets the partners to change it to (referral_partner_credit)
    v := app.door_pre5851(p_user, p_aal, p_call, p_name, p);
    select b.referral_partner_id, pr.business_name into v_partner, v_name
      from bookings b left join referral_partners pr on pr.id = b.referral_partner_id where b.id = (v #>> '{booking,id}')::uuid;
    return v || jsonb_build_object('referral_partner', case when v_partner is null then null else jsonb_build_object('id', v_partner, 'name', v_name) end,
      'partners', case when app.user_is_admin(p_user) then coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.business_name) order by x.business_name)
                                                                      from referral_partners x where x.status in ('active', 'paused')), '[]'::jsonb) end);
  end if;
  return app.door_pre5851(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5851(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre5851(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre5851(uuid, text, text, text, jsonb) to service_role;
