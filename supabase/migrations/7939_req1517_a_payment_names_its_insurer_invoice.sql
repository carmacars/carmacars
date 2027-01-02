-- REQ-1517 (Jan 1 2027). A payment of an insurer names the invoice it paid. 7940 fills it in and uses it; it is a file of its own so that pages
-- that read payments do not wait for that.
alter table payments add column if not exists insurer_invoice_id uuid references insurer_invoices (id);
comment on column payments.insurer_invoice_id is 'The insurer invoice this payment paid (REQ-1517): the insurer''s money, never the renter''s';
create index if not exists payments_insurer_invoice_idx on payments (insurer_invoice_id) where insurer_invoice_id is not null;
