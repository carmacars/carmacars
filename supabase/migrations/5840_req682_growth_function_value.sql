-- 5840 (REQ-682, the owner, Nov 30): "one more staff portal/account called a growth operator ... in charge of all marketing
-- and ads and SEO and leads ... salespeople and lead generation and town hall and admin weekly calls. And reviewing
-- analytics of each car." The staff function value only: 5841 uses it (a new enum value is usable after its transaction).
alter type va_function add value if not exists 'growth';
