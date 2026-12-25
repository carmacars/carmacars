-- 7619 (REQ-1360, REQ-946): an index for each of the two new links to another table, as every link has. SCHEMA_MARKER 7619.
create index if not exists deposit_hold_tries_old_payment_idx on deposit_hold_tries (old_payment_id);
create index if not exists program_settings_field_default_person_idx on program_settings (field_default_person);
