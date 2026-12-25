-- 7615 (REQ-593): one short bio and one first post for every social profile. The Web presence copy boxes carry them, and each
-- social target's steps paste those words. Business listings keep the longer Description from Site settings.
create or replace function app.web_presence_details() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_array(
    jsonb_build_array('Name', coalesce(nullif(s.business_name, ''), s.brand_name)),
    jsonb_build_array('Address', concat_ws(', ', nullif(s.business_street, ''), nullif(s.business_city, ''), nullif(concat_ws(' ', nullif(s.business_region, ''), nullif(s.business_postal_code, '')), ''))),
    jsonb_build_array('Phone', s.phone_display),
    jsonb_build_array('Website', s.site_url),
    jsonb_build_array('Hours', s.opening_hours_text),
    jsonb_build_array('Category', array_to_string(s.business_categories, ', ')),
    jsonb_build_array('Description', s.business_description),
    jsonb_build_array('Social bio', 'Toronto car rentals by the day, week or month. We deliver. carmacars.ca'),
    jsonb_build_array('First post', 'Toronto car rentals by the day, week or month. We deliver to your door and to Pearson and Billy Bishop. Book at carmacars.ca'))
    from site_settings s limit 1
$$;

revoke all on function app.web_presence_details() from public, anon, authenticated;
grant execute on function app.web_presence_details() to service_role;

update web_presence_targets t set steps = v.steps
  from (values
    ('Instagram', 'Edit profile: name CarmaCars, category Car Rental, the address, the phone, the link carmacars.ca and the Social bio. Then post the First post.'),
    ('TikTok', 'Edit profile: name CarmaCars, the Social bio and the link carmacars.ca. Then post the First post.'),
    ('Facebook Page', 'Put the Social bio, the website link, the address and the hours on the CarmaCars Page. Then post the First post.'),
    ('LinkedIn company page', 'Create the CarmaCars company page with the website link and the Social bio. Then post the First post.'),
    ('YouTube channel', 'Create the CarmaCars channel; under Customization > Profile paste the Social bio and the link carmacars.ca. Then post the First post.'),
    ('Threads', 'Sign in with the CarmaCars Instagram, set the Social bio and the link carmacars.ca. Then post the First post.'),
    ('Reddit account', 'Create an account whose name says CarmaCars, with the Social bio as its description. Every answer says who we are. Then post the First post.')
  ) v(name, steps)
 where t.name = v.name and t.kind = 'profile';
