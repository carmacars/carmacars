-- 7522 (REQ-1326): every auto insurer that writes in Ontario is a saved company with the claims line it publishes, so its calls
-- carry its name and the phone's Insurance tab can call it. Dec 21: "every single insurance company should be saved as a contact".
-- Read on Dec 24 2026 on each company's own site; Intact, Pembridge, Pafco, Jevco and SGI Canada (whose sites could not be read)
-- from at least two Ontario brokers' claims pages that agree. A company already saved (by any name matching its pattern) is left as
-- it is, and a number staff typed is never replaced. Nothing is sent to anyone.
create temp table t7522 (name text, phone text, pattern text) on commit drop;
insert into t7522 values
    ('Intact Insurance', '1-866-464-2424', '^intact'),
    ('Aviva Canada', '1-866-692-8482', '^aviva'),
    ('The Co-operators', '1-877-682-5246', 'co-?operators'),
    ('CUMIS', '1-800-810-2847', '^cumis'),
    ('Wawanesa Insurance', '1-844-929-2637', '^wawanesa'),
    ('Travelers Canada', '1-800-661-5522', '^travelers'),
    ('RSA Canada', '1-800-319-9993', '^(rsa|royal (&|and) sun)'),
    ('Sonnet Insurance', '1-844-766-6384', '^sonnet'),
    ('Onlia Insurance', '1-844-472-7905', '^onlia'),
    ('Unica Insurance', '1-866-864-1113', '^unica'),
    ('Coachman Insurance', '1-800-361-2622', '^coachman'),
    ('Chubb Canada', '1-800-532-4822', '^chubb'),
    ('The Commonwell Mutual', '1-855-436-5883', 'commonwell'),
    ('Peel Mutual', '1-800-268-3069', '^peel'),
    ('Portage Mutual', '1-888-796-1438', '^portage'),
    ('Trillium Mutual', '1-800-265-3020', '^trillium'),
    ('Dufferin Mutual', '1-800-265-9115', '^dufferin'),
    ('Optimum General', '1-800-461-6110', '^optimum'),
    ('Square One Insurance', '1-855-331-6933', '^square one'),
    ('Federated Insurance', '1-855-616-6262', '^federated'),
    ('Pembridge Insurance', '1-800-387-0462', '^pembridge'),
    ('Pafco Insurance', '1-800-387-0462', '^pafco'),
    ('Jevco Insurance', '1-866-864-1112', '^jevco'),
    ('SGI Canada', '1-877-844-8460', '^sgi'),
    ('Desjardins Insurance', '1-888-776-8343', '^desjardins'),
    ('Economical Insurance', '1-800-607-2424', '^economical'),
    ('Allstate Canada', '1-800-387-0462', '^allstate'),
    ('Belairdirect', '1-877-228-2656', '^belair'),
    ('CAA Insurance', '1-877-222-1717', '^caa\M'),
    ('Definity Insurance', '1-800-607-2424', '^definity'),
    ('Echelon Insurance', '1-866-252-2854', '^echelon'),
    ('Gore Mutual', '1-844-974-4673', '^gore mutual'),
    ('TD Insurance', '1-866-454-8910', '^td\M'),
    ('Primmum Insurance', '1-866-454-8910', '^primmum'),
    ('The Personal', '1-888-785-5502', '^the personal'),
    ('Zurich Canada', '1-866-345-3454', '^zurich');
-- a company saved without a number gets it
update insurers i set claims_phone = d.phone from t7522 d where i.name ~* d.pattern and nullif(btrim(i.claims_phone), '') is null;
insert into insurers (name, claims_phone, notes)
select d.name, d.phone, 'Claims line published by the company, saved Dec 24 2026 (7522).'
  from t7522 d
 where not exists (select 1 from insurers i where i.name ~* d.pattern)
on conflict do nothing;
