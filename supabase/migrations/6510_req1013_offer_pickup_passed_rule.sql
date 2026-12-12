-- 6510 (REQ-1013): the scheduled job offers-expire failed every run after 6408 shipped (Dec 12 00:00Z):
-- "Task type offer_pickup_passed has no rule: give the queue and the title". 6408 raises that To do from
-- app.expire_offers but never added its row to task_rules. This adds the rule. Re-run safe.
insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description) values
  ('offer_pickup_passed', 'cs', 'The pickup time passed while the offer is still open', 'normal', 'none', null,
   'An offer is open but its pickup time already passed (6408). It stays open its full time. Move the dates (Edit the offer) so the renter can still accept and pay.')
on conflict (task_type) do nothing;
