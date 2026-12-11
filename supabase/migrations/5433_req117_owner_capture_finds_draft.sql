-- 5433 (R50 hotfix 2; REQ-117, REQ-038): an owner application lead gets its draft whichever of the two was saved first.
-- 0344 linked a draft to a capture that was made before it (app.owner_draft_to_lead, on the draft). The other order, the
-- first autosave a few milliseconds before the capture with no draft cookie yet (the browser had not read the save's reply),
-- left the lead with no car, no estimate and no draft until the visitor changed the draft's email or mobile: the "finish your
-- application" chase had no link to send. CI run 46261817651: tests/e2e/r26-owner-start.spec.ts on a phone, the lead with
-- vehicle_text null for 45 s; reproduced locally with four of the test at once (the draft 12 ms before the capture).
-- Now app.capture_contact, after it makes the lead, touches the newest open draft that holds the capture's email or mobile:
-- the draft's own trigger then links the capture and updates the lead (the car, the calculator, the draft).
-- From the live definition (0344, unchanged since). SCHEMA_MARKER 5433. Re-run safe: create or replace.
create or replace function app.capture_contact(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.capture_contact_pre0344(p);
  c contact_captures;
  v_draft uuid;
begin
  if p ->> 'form' = 'owner_application' and nullif(v ->> 'capture_id', '') is not null then
    perform app.owner_capture_lead((v ->> 'capture_id')::uuid);
    select * into c from contact_captures where id = (v ->> 'capture_id')::uuid;
    if c.id is not null and c.draft_id is null and c.done_at is null and (c.email is not null or app.phone_key(c.phone) is not null) then
      select d.id into v_draft from form_drafts d
       where d.form_code = 'owner_application' and d.submitted_at is null and d.expires_at > now()
         and ((c.email is not null and app.capture_clean_email(d.data #>> '{owner,email}') = c.email)
              or (app.phone_key(c.phone) is not null and app.phone_key(d.data #>> '{owner,phone}') = app.phone_key(c.phone)))
       order by d.updated_at desc limit 1;
      if v_draft is not null then update form_drafts set data = data where id = v_draft; end if;
    end if;
  end if;
  return v;
end $$;
