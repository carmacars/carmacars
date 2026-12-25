-- REQ-1385 (the owner, Dec 25 2026: "Automate all of these things so I never have to do them again"): the switch and the marks of
-- an owner's application that the website approves by itself. Only the columns: 7690 uses them.
alter table program_settings
  add column owner_auto_approve      boolean not null default true,
  add column owner_auto_approve_from timestamptz not null default now();
comment on column program_settings.owner_auto_approve is 'REQ-1385: the website approves an owner''s application on the standard terms by itself. Off: every application waits for an Admin.';
comment on column program_settings.owner_auto_approve_from is 'REQ-1385: only applications made from this moment on (the day this went live): the ones that waited before are decided by a person.';
alter table owner_applications add column auto_approved_at timestamptz;
comment on column owner_applications.auto_approved_at is 'REQ-1385: the website approved this application by itself; decided_by is the signing Admin it was done for.';
alter table owner_terms add column list_terms jsonb;
comment on column owner_terms.list_terms is 'REQ-1385: set when the website approved the car: the price list fees it wrote. While the row still has them, nobody agreed other terms.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);
