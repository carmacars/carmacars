-- REQ-1446, the data part of 7852 in its own file: payments stay readable while it runs.
-- tries made before the runner said which answers were refusals count as unclear
update public.payments set server_unclear = true where server_action = 'refund_deposit' and status = 'pending' and server_attempts > 0;
