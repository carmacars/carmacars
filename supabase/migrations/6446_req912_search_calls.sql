-- 6446 (REQ-912, Abbas Dec 12 2026, follow-up to 6445): call logs and recordings in the one search.
-- app.admin_search also finds Quo calls and texts (by number, name, transcript, summary, voicemail text and text body), browser (Twilio) calls
-- (by number, staff name, transcript) and extension voicemails (by caller number). Each opens the Texts and calls inbox on that thread.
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

alter function app.admin_search(uuid, text) rename to admin_search_pre6446;
create function app.admin_search(p_admin uuid, p_q text) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.admin_search_pre6446(p_admin, p_q);
  q text := btrim(coalesce(p_q, ''));
  l text;
  d text;
begin
  if length(q) < 2 then return v; end if;
  l := '%' || replace(replace(replace(lower(q), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  d := nullif(regexp_replace(q, '\D', '', 'g'), '');
  if length(d) < 3 then d := null; end if;
  return jsonb_set(v, '{groups}', (v -> 'groups') || jsonb_build_array(
    jsonb_build_object('key', 'quo_calls', 'label', 'Calls and texts (Quo)', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', concat_ws(' · ', coalesce(nullif(t.name, ''), t.number), initcap(pa.kind::text), pa.started_at::date::text),
                                  'sub', concat_ws(' · ', t.number, pa.direction::text, case when pa.missed then 'missed' end,
                                                   left(coalesce(nullif(pa.quo_summary::text, ''), nullif(pa.ai_summary, ''), nullif(pa.voicemail_text, ''), nullif(pa.body, ''), left(pa.transcript::text, 80)), 90)),
                                  'href', '/admin/visitors?view=chat&inbox=phone&id=' || t.id) x
          from phone_activity pa join phone_threads t on t.id = pa.thread_id
         where lower(coalesce(t.name, '')) like l or (d is not null and regexp_replace(coalesce(t.number, ''), '\D', '', 'g') like '%' || d || '%')
            or lower(coalesce(pa.transcript::text, '')) like l or lower(coalesce(pa.quo_summary::text, '')) like l or lower(coalesce(pa.ai_summary, '')) like l
            or lower(coalesce(pa.voicemail_text, '')) like l or lower(coalesce(pa.body, '')) like l
         order by pa.created_at desc limit 8) s), '[]'::jsonb)),
    jsonb_build_object('key', 'browser_calls', 'label', 'Browser calls and recordings', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', concat_ws(' · ', coalesce(su.full_name, 'Staff'), 'to ' || oc.to_number, oc.started_at::date::text),
                                  'sub', concat_ws(' · ', replace(oc.status::text, '_', ' '), replace(oc.outcome::text, '_', ' '), oc.duration_seconds || ' s', case when oc.recording_key is not null then 'recorded' end, left(oc.transcript_text, 90)),
                                  'href', case when oc.booking_id is not null then '/admin/bookings/' || (select booking_number from bookings where id = oc.booking_id)
                                               when oc.owner_id is not null then '/admin/owners/' || oc.owner_id else '/admin/visitors?view=chat&inbox=phone' end) x
          from outbound_calls oc left join users su on su.id = oc.staff_user_id
         where (d is not null and regexp_replace(coalesce(oc.to_number, ''), '\D', '', 'g') like '%' || d || '%')
            or lower(coalesce(su.full_name, '')) like l or lower(coalesce(oc.transcript_text, '')) like l
         order by oc.created_at desc limit 8) s), '[]'::jsonb)),
    jsonb_build_object('key', 'voicemails', 'label', 'Extension voicemails', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', concat_ws(' · ', 'Voicemail from ' || vm.from_number, vm.created_at::date::text), 'sub', concat_ws(' · ', 'extension ' || vm.extension, vm.seconds || ' s'), 'href', '/admin/visitors?view=chat&inbox=phone') x
          from staff_voicemails vm where d is not null and regexp_replace(coalesce(vm.from_number, ''), '\D', '', 'g') like '%' || d || '%'
         order by vm.created_at desc limit 8) s), '[]'::jsonb))));
end $$;
select pg_temp.copy_grants('app.admin_search(uuid, text)'::regprocedure, 'app.admin_search_pre6446(uuid, text)'::regprocedure);
revoke all on function app.admin_search_pre6446(uuid, text) from public, anon, authenticated;
grant execute on function app.admin_search_pre6446(uuid, text) to service_role;
