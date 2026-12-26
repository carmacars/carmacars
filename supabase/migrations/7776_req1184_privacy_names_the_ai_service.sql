-- 7776 (REQ-1184, Dec 25 2026; test: supabase/tests/56_phone_sign_in.sql): the privacy policy names the AI service.
-- App Store rule 5.1.2(i): the app asks before a licence photo, a chat message or a voice note is read by another company's AI,
-- and the policy says who that is (section 4). Same text as docs/source/website_terms_policies.md. Runs once: a policy that has
-- the line, or no service providers line (a database without the site's texts), is left alone.
update site_content_blocks
   set body = replace(body, '- **Service providers.** Hosting,', $t$- **AI reading.** Cloudflare, which runs AI models for us. They can read licence and selfie photos, chat messages and voice notes, to check a licence, answer a question or write down your words. Our staff can check what they say. The app asks you first.
- **Service providers.** Hosting,$t$), updated_at = now()
 where block_key = 'legal.privacy' and body like '%- **Service providers.** Hosting,%' and body not like '%- **AI reading.**%';
update site_content_blocks set data = data || jsonb_build_object('last_updated', to_char(app.today(), 'FMMonth FMDD, YYYY')), updated_at = now()
 where block_key = 'legal.meta' and exists (select 1 from site_content_blocks where block_key = 'legal.privacy' and body like '%- **AI reading.**%');
