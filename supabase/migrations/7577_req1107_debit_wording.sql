-- 7577 (REQ-1107, REQ-1045): two guides and the young drivers page said debit cards are not accepted, while every car page and
-- the checkout take one with a higher deposit and a fee (6715). The no credit card page said the deposit is
-- the one on the car's page: with debit it is higher on every car (app.debit_deposit_cents). One answer everywhere. Each line replaces one exact sentence, in
-- the seeded wording or the wording written later (seo/batches), and does nothing where the sentence is not there (a text
-- changed by staff stays as it is). The old batch files keep the old words: do not import them again.
-- SCHEMA_MARKER 7577.

do $$
declare r record;
begin
  for r in
    select * from (values
      ('articles', 'what-you-need-to-rent-a-car-in-toronto',
        'Debit cards and prepaid cards are not accepted.',
        'A debit card in your own name works too, with a higher deposit and a fee, both shown before you pay. Prepaid cards are not accepted.'),
      ('articles', 'what-you-need-to-rent-a-car-in-toronto',
        'No. CarmaCars needs a credit card in the renter''s own name for the payment and the deposit. Debit and prepaid cards are not accepted.',
        'Yes. A debit card in the renter''s own name works too, with a higher deposit and a fee, both shown before you pay. You can also pay by e-Transfer, with a higher deposit. Prepaid cards are not accepted.'),
      ('articles', 'what-you-need-to-rent-a-car-in-toronto',
        'Debit and prepaid cards are not accepted.',
        'A debit card in your own name works too, with a higher deposit and a fee, both shown before you pay. Prepaid cards are not accepted.'),
      ('articles', 'what-you-need-to-rent-a-car-in-toronto',
        'No. A credit card in the renter''s name is needed for the payment and the deposit.',
        'Yes. A debit card in the renter''s name works too, with a higher deposit and a fee, both shown before you pay. You can also pay by e-Transfer, with a higher deposit.'),
      ('articles', 'insurance-replacement-rental-while-your-car-is-repaired',
        'Yes, in your own name. It holds the deposit and pays for anything the insurer does not.',
        'No, a debit card in your own name works too, with a higher deposit and a fee. The card holds the deposit and pays for anything the insurer does not.'),
      ('articles', 'renting-a-car-in-toronto-as-a-young-driver',
        'Debit cards and prepaid cards are not accepted, and you cannot use a parent''s card for your own rental.',
        'A debit card in your own name works too, with a higher deposit and a fee, both shown before you pay. Prepaid cards are not accepted, and you cannot use a parent''s card for your own rental.'),
      ('articles', 'renting-a-car-in-toronto-as-a-young-driver',
        'Debit cards and prepaid cards are not accepted, and a parent''s card cannot be used for your rental.',
        'A debit card in your own name works too, with a higher deposit and a fee, both shown before you pay. Prepaid cards are not accepted, and a parent''s card cannot be used for your rental.'),
      ('articles', 'insurance-replacement-rental-while-your-car-is-repaired',
        'Yes, in your name, for the deposit and any charges the insurer does not cover.',
        'No, a debit card in your own name works too, with a higher deposit and a fee. The card holds the deposit and pays any charges the insurer does not cover.'),
      ('articles', 'renting-a-car-in-toronto-as-a-young-driver',
        'The credit card must be in the renter''s name, because it',
        'The card must be in the renter''s name, because it'),
      ('articles', 'renting-a-car-in-toronto-as-a-young-driver',
        'You need a credit card in your own name.',
        'You need a card in your own name, and a credit card has the lowest deposit.'),
      ('articles', 'renting-a-car-in-toronto-as-a-young-driver',
        'licence and a credit card in your name, on any car',
        'licence and a card in your name, on any car'),
      ('seo_pages', 'young-drivers',
        'Debit cards are not accepted on this page.',
        'A debit card works too, with a higher deposit and a fee, both shown before you pay.'),
      ('seo_pages', 'young-drivers',
        'No. The payment and the deposit need a credit card in the renter''s name.',
        'Yes. A debit card in the renter''s name works too, with a higher deposit and a fee, both shown before you pay.'),
      ('seo_pages', 'young-drivers',
        'licence and a credit card in your name.',
        'licence and a card in your name.'),
      ('seo_pages', 'markham',
        'Yes, a credit card in the renter''s name, for the payment and the deposit.',
        'No. With a credit card the deposit is lowest; a debit card in the renter''s name works too, with a higher deposit and a fee.'),
      ('seo_pages', 'markham',
        'A credit card in the renter''s name, for the payment and the deposit.',
        'With a credit card the deposit is lowest. A debit card in the renter''s name works too, with a higher deposit and a fee.'),
      ('seo_pages', 'no-credit-card',
        'Most of our cars need a credit card in the renter''s name. The cars on this page are the exception: a debit card in your own name pays for the rental and holds the deposit.',
        'You do not need a credit card for the cars on this page: a debit card in your own name pays for the rental and holds the deposit. With debit the deposit is higher and a fee is added, both shown before you pay.'),
      ('seo_pages', 'no-credit-card',
        'Most of our cars need a credit card in the renter''s name for the payment and the deposit. The cars listed on this page are the exceptions: on each of them, a debit card in your own name pays for the rental and holds the deposit.',
        'You do not need a credit card for the cars listed on this page: a debit card in your own name pays for the rental and holds the deposit. With debit the deposit is higher and a fee is added, both shown before you pay.'),
      ('seo_pages', 'no-credit-card',
        'The deposit shown on the car''s page comes off the same card',
        'The deposit, which is higher than with a credit card, comes off the same card'),
      ('seo_pages', 'no-credit-card',
        'The deposit shown on the car''s page is taken from the same card',
        'The deposit, which is higher than with a credit card, is taken from the same card'),
      ('seo_pages', 'no-credit-card',
        'The deposit is the one shown on the car''s page, taken from your debit card',
        'Yes. With a debit card it is higher than the one on the car''s page, and a fee is added. You see both before you pay. The deposit is taken from your debit card'),
      ('site_content_blocks', 'home.how_steps',
        'with a credit card in your name.',
        'with a card in your name.'),
      ('site_content_blocks', 'home.requirements',
        'A credit card in your own name.',
        'A credit card in your own name, or a debit card with a higher deposit.'),
      ('site_content_blocks', 'faq.payment',
        'Through our online checkout, with a credit card in the renter’s own name.',
        'Through our online checkout, with a credit card in the renter’s own name. A debit card or an e-Transfer works too, with a higher deposit.')
    ) as x (tbl, k, old_text, new_text)
  loop
    if r.tbl = 'articles' then
      update articles set body_md = replace(body_md, r.old_text, r.new_text), faq = replace(faq::text, r.old_text, r.new_text)::jsonb
       where slug = r.k and (position(r.old_text in body_md) > 0 or position(r.old_text in faq::text) > 0);
    elsif r.tbl = 'seo_pages' then
      update seo_pages set copy = replace(copy::text, r.old_text, r.new_text)::jsonb
       where slug = r.k and position(r.old_text in copy::text) > 0;
    elsif r.tbl = 'site_content_blocks' then
      update site_content_blocks set body = replace(body, r.old_text, r.new_text), data = replace(data::text, r.old_text, r.new_text)::jsonb
       where block_key = r.k and position(r.new_text in coalesce(body, '') || coalesce(data::text, '')) = 0
         and position(r.old_text in coalesce(body, '') || coalesce(data::text, '')) > 0;
    end if;
  end loop;
end $$;

-- the other pages that ask for "a credit card in your name" (the cities, young and new drivers, luxury, the Turo pages, a few
-- cars): a credit or debit card. The checklist guide keeps its credit card line (the debit line follows it), and the text about
-- credit card coverage has no such phrase. The Turo pages also said "an valid driver licence".
create function pg_temp.card_words(t text) returns text language sql immutable as $$
  select replace(replace(replace(replace(
           regexp_replace(regexp_replace(t, '\y([Aa]) credit card (in|under) (your own|your|their own|their|the renter''s own|the renter''s) name', '\1 credit or debit card \2 \3 name', 'g'),
                          '\ya credit card with your name on it', 'a credit or debit card with your name on it', 'g'),
           'the credit card you paid with', 'the card you paid with'), 'An valid ', 'A valid '), ' an valid ', ' a valid '), 'an valid driver', 'a valid driver')
$$;

update seo_pages set copy = pg_temp.card_words(copy::text)::jsonb
 where slug <> 'no-credit-card' and pg_temp.card_words(copy::text) <> copy::text;
update articles set body_md = pg_temp.card_words(body_md), faq = pg_temp.card_words(faq::text)::jsonb
 where slug <> 'what-you-need-to-rent-a-car-in-toronto' and slug not like '%credit-card%'
   and (pg_temp.card_words(body_md) <> body_md or pg_temp.card_words(faq::text) <> faq::text);
update vehicle_listings set faq = pg_temp.card_words(faq::text)::jsonb where faq is not null and pg_temp.card_words(faq::text) <> faq::text;
