-- 5803 (REQ-487). The public FAQ says who may drive on a licence from outside Ontario (the owner: "we can rent to foreign licenses
-- if the primary driver is an Ontario license. The foreign license must be an additional driver."). The rule itself is in 0602
-- (the main driver must hold an Ontario licence; a main driver with another licence is moved to additional and the booking waits
-- for an Ontario main driver; an additional driver's licence may be from anywhere). The requirements page carries the same
-- words (web/src/app/requirements/page.tsx). Added once; an Admin's own edit of the group is kept. No applied migration is edited.
insert into site_content_blocks (block_key, page, kind, body, data, sort_order)
select 'faq.licence', 'faq', 'faq', 'Driver''s licence',
       jsonb_build_object('id', 'licence', 'items', jsonb_build_array(
         jsonb_build_object('question', 'Can I rent with a licence from outside Ontario?',
           'answer', 'Yes, as an additional driver. The main driver must hold an Ontario licence. A driver with a licence from another province or country can be added as an additional driver on that booking. Each additional driver is verified and signs the agreement.'),
         jsonb_build_object('question', 'What if my licence is not from Ontario and I am the only driver?',
           'answer', 'We cannot rent to you on your own. Ask a friend or family member with an Ontario licence to be the main driver, and you can drive as an additional driver. Tell us when you send your request.'))),
       coalesce((select max(b.sort_order) from site_content_blocks b where b.page = 'faq'), 0) + 1
 where not exists (select 1 from site_content_blocks x where x.block_key = 'faq.licence');
