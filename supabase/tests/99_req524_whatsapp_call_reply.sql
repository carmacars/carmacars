-- REQ-524: a WhatsApp call gets one reply that points to the regular phone line (migration 5804). Fixtures: none needed.
select test.suite('99 req524 whatsapp call reply');
update site_settings set phone = '2893125991';
select test.ok('the default words point to the phone line on the website, with no number, token or email address',
  (select auto_reply_whatsapp_call_text like '%carmacars.ca%' and auto_reply_whatsapp_call_text !~ '[0-9]{3}[- ]?[0-9]{3}'
          and auto_reply_whatsapp_call_text not like '%{{%' and auto_reply_whatsapp_call_text not like '%@%' from app.settings()));
select test.ok('REQ-613: the server config never fills in the phone number of the Contact settings',
  (public.server_meta_messaging() ->> 'call_text') not like '%' || app.phone_display('2893125991') || '%'
  and (public.server_meta_messaging() ->> 'call_text') not like '%2893125991%');
select test.eq('the server config gives the words as they are', public.server_meta_messaging() ->> 'call_text', (select auto_reply_whatsapp_call_text from app.settings()));
select test.eq('the first claim of a call id is true, the retry is false',
  public.server_whatsapp_call_claim('wacid.req524') || '/' || public.server_whatsapp_call_claim('wacid.req524'), 'true/false');
select test.eq('another call is claimed on its own', public.server_whatsapp_call_claim('wacid.req524b'), true);
select test.eq('only the id is kept', (select count(*) from whatsapp_call_replies where call_id like 'wacid.req524%'), 2::bigint);
select test.ok('the server''s key only', not has_function_privilege('anon', 'public.server_whatsapp_call_claim(text)', 'execute') and not has_function_privilege('authenticated', 'public.server_whatsapp_call_claim(text)', 'execute'));
select test.ok('the table is closed to the public', not has_table_privilege('anon', 'public.whatsapp_call_replies', 'select'));
