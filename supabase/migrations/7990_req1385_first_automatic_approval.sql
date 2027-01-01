-- REQ-1385, what the first automatic approval showed (Jan 1 2027):
-- 1. opening the signing page makes the agreements' files in the owner's name, and each one raised "Owner document uploaded".
--    Nobody uploaded anything, and no person could settle it. A file the site makes to be signed asks nobody.
-- 2. the welcome email said "we are checking your car, its terms come within 1 business day" and "approved" together.
--    What waits to be sent when the website approves is dropped: the approval says it all.
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7990: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

-- a file made from a template carries the template's version; an upload never does
select pg_temp.patch_fn('app.ops_task_trigger()'::regprocedure,
  $o$    if (to_jsonb(new) ->> 'owner_id') is not null or (to_jsonb(new) ->> 'vehicle_id') is not null then$o$,
  $n$    if new.template_version is null and ((to_jsonb(new) ->> 'owner_id') is not null or (to_jsonb(new) ->> 'vehicle_id') is not null) then   -- 7990$n$);

select pg_temp.patch_fn('app.owner_app_settle(uuid)'::regprocedure,
  $o$  return jsonb_build_object('approved', true,$o$,
  $n$  -- 7990: "we are checking it" and "sign the main agreement" are not sent beside the approval
  update app_events e set processed_at = now(), process_note = 'the website approved the application first (7990)'
    from owner_applications a where a.id = p_application and e.processed_at is null
     and ((e.code = 'owner_master_agreement_ready' and e.entity_id = a.owner_id)
       or (e.code = 'owner_application_received' and e.entity_id in (select ob.id from vehicle_onboardings ob where ob.application_id = a.id)));
  update notification_outbox x set status = 'skipped', status_reason = 'the website approved the application first (7990)', locked_at = null
    from owner_applications a where a.id = p_application and x.owner_id = a.owner_id and x.status in ('queued', 'delayed')
     and x.created_at >= a.created_at
     and (x.code = 'owner_master_agreement_ready'
       or (x.code = 'owner_application_received' and x.entity_id in (select ob.id from vehicle_onboardings ob where ob.application_id = a.id)));
  return jsonb_build_object('approved', true,$n$);

update notification_catalogue set preheader = 'Your owner portal shows the one thing to do next.' where code = 'owner_application_approved';

-- the open To dos about such files
update tasks t set status = 'done', completed_at = now(), completion_note = 'Closed by itself: the website made this file to be signed, nobody uploaded it (REQ-1385)'
  from documents d where d.id = t.related_id and t.task_type = 'check_owner_document' and t.status in ('open', 'in_progress', 'waiting') and d.template_version is not null;
