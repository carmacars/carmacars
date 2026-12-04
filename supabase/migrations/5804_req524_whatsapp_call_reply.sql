-- 5804 (REQ-524). When somebody calls CarmaCars on WhatsApp, they get one automatic reply that points them to the regular phone line
-- (the owner: "Anytime somebody calls us on WhatsApp, tell them to call us back on the regular phone line"). Meta's webhook (the
-- "calls" field) tells the site about the call; the reply goes out on WhatsApp once per call.
--   1. Program settings (group "AI auto-replies"): auto_reply_whatsapp_call_text, the words; {{phone}} is the phone number of the
--      Contact settings (site_settings.phone). It follows the WhatsApp auto-reply switch (auto_reply_whatsapp).
--   2. whatsapp_call_replies: the Meta call ids already answered (a retried delivery never sends a second reply).
--   3. public.server_whatsapp_call_claim (the server's key only): true once per call id.
--   4. public.server_meta_messaging also gives call_text with the phone filled in.
-- No applied migration is edited.
alter table program_settings
  add column if not exists auto_reply_whatsapp_call_text text not null default 'Thank you for calling. We cannot take calls on WhatsApp. Please call us back on our regular phone line: {{phone}}.' check (length(btrim(auto_reply_whatsapp_call_text)) between 10 and 600);
comment on column program_settings.auto_reply_whatsapp_call_text is 'AI auto-replies (5804): the reply to a WhatsApp call; {{phone}} is the phone number of the Contact settings.';

create table if not exists whatsapp_call_replies (
  call_id    text primary key check (length(call_id) between 1 and 200),
  created_at timestamptz not null default now()
);
comment on table whatsapp_call_replies is 'REQ-524 (5804): the WhatsApp call ids already answered with the regular phone line. No phone number is kept.';
alter table whatsapp_call_replies enable row level security;
create policy admin_all on whatsapp_call_replies for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on whatsapp_call_replies from public, anon, authenticated;
grant select on whatsapp_call_replies to authenticated;
grant all on whatsapp_call_replies to service_role;

create function public.server_whatsapp_call_claim(p_call text) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  insert into whatsapp_call_replies (call_id) values (left(btrim(coalesce(p_call, '')), 200)) on conflict do nothing;
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke all on function public.server_whatsapp_call_claim(text) from public, anon, authenticated;
grant execute on function public.server_whatsapp_call_claim(text) to service_role;

create or replace function public.server_meta_messaging() returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  m meta_publishing;
  s program_settings := app.settings();
  v_phone text := (select app.phone_display(coalesce(nullif(ss.phone, ''), '')) from site_settings ss limit 1);
begin
  select * into m from meta_publishing limit 1;
  return jsonb_build_object('verify_token', s.auto_reply_meta_verify_token, 'graph_version', coalesce(m.graph_version, 'v21.0'),
    'page_id', m.page_id, 'ig_user_id', m.ig_user_id, 'whatsapp_phone_id', s.auto_reply_whatsapp_phone_id,
    'page_token', case when m.token_ref is not null and (app.auto_reply_on('messenger') or app.auto_reply_on('instagram')) then app.crm_secret_get(m.token_ref) end,
    'call_text', case when coalesce(v_phone, '') = '' then null else replace(s.auto_reply_whatsapp_call_text, '{{phone}}', v_phone) end,
    'on', jsonb_build_object('messenger', app.auto_reply_on('messenger'), 'instagram', app.auto_reply_on('instagram'), 'whatsapp', app.auto_reply_on('whatsapp')));
end $$;

select set_config('app.settings_gen', gen_random_uuid()::text, true);
