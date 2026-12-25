# The order of every list (REQ-1336)

One line a list: where it is drawn, its order before December 24, 2026, the date that matters, and its order now.
A list opens newest first by its date, keeps a Sort control and remembers the choice per person (`list_sorts`, 7558).
Where the order is the meaning (a schedule, steps, a queue, a rate table) the list keeps it and the code says why.
"As the read gives it" means the page drew the rows as the database returned them; many of those were already newest first.
A list the lint does not see (a list whose rows show no date) is not here. New lists: `web/tests/lint/component-rules.mjs`, rule list-order.

840 lists: 205 newest first with the control, 214 short lists newest first, 26 that open in their own order with the control, 395 that keep their order.
A list of work (the longest waiting, the unpaid, the next date first) opens in the order the database gives: `order="To do: ..."` beside `list=`. Its Sort control still offers Newest first and Oldest first.

## Lists that load a capped number of rows

"Oldest first" starts at the oldest row of all (the page passes the sort to the read, `listOrder`): bookings, renters, leads, payments, refunds, deposits, disputes, claims, incidents, statements, owner and insurer invoices (also on Finance), reviews, company expenses, investors, expired offers, emails sent and blocked, audit and data access logs.

"Oldest first" sorts only the newest rows that were loaded (the function has a fixed limit and takes no sort; each needs a migration):
- 300: call flags, payouts, general and partner invoices, guide readers, bank lines. 500: hiring applications, staff tasks (by due date).
- 200: Turo trips, unmatched calls and emails, typed contacts, notices read, field spending, partner sign-ups, reward points, blocked contacts, referral payouts and earnings, codes sent to people.
- 100: game leads, bug reports, automatic debits, tracker events. 60 or less: debit runs and notices, voicemails, Google reviews, owner rewards, coverage clicks, tips and hours of one person, partner bookings of one partner, odometer readings of one car, marketplace log.

## Admin

- `app/admin/academy/page.tsx:35` Progress by staff member | before: as the read gives it | date: none | stays: one row a person, no date that orders them
- `app/admin/academy/page.tsx:44` Guide me: walkthroughs in the live screens | before: as the read gives it | date: none | stays: one row a person, with totals
- `app/admin/academy/page.tsx:51` | before: as the read gives it | date: none | stays: totals by guide
- `app/admin/academy/staff/[id]/page.tsx:40` | before: the same | date: none | stays: the learning paths in course order
- `app/admin/academy/staff/[id]/page.tsx:45` Reset sections for ... | before: the same | date: none | stays: the lessons in course order
- `app/admin/academy/staff/[id]/page.tsx:55` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `app/admin/academy/staff/[id]/page.tsx:71` Voided or flagged attempts | before: as the read gives it | date: at | newest first; Sort control, remembered (academy-voided)
- `app/admin/applications/[id]/page.tsx:90` Documents uploaded (...) | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `app/admin/applications/page.tsx:30` Owner applications | before: as the read gives it | date: created_at | newest first; Sort control, remembered (owner-applications)
- `app/admin/call-flags/page.tsx:29` Flags | before: as the read gives it | date: at | usual order: To do: flags nobody has reviewed first; Sort control, remembered (call-flags)
- `app/admin/call-flags/page.tsx:38` Words that flag a call | before: as the read gives it | date: none | stays: settings: words by category
- `app/admin/company-documents/[id]/page.tsx:48` Who signs | before: the same | date: none | stays: the signers in signing order
- `app/admin/company-documents/[id]/page.tsx:94` Version history (...) | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `app/admin/company-documents/page.tsx:31` Add a document | before: the same | date: none | stays: the kinds of document, a fixed order
- `app/admin/company-documents/page.tsx:35` Add a document | before: the same | date: none | stays: current documents by name, archived ones last
- `app/admin/company-documents/page.tsx:52` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `app/admin/contact-blocks/page.tsx:19` Blocked contacts | before: as the read gives it | date: at | newest first; Sort control, remembered (contact-blocks)
- `app/admin/damages/Incidents.tsx:23` Claims | before: as the read gives it | date: created_at | newest first; Sort control, remembered (claims)
- `app/admin/damages/Incidents.tsx:30` Incidents | before: as the read gives it | date: occurred_at | newest first; Sort control, remembered (incidents)
- `app/admin/damages/page.tsx:39` Work queue | before: as the read gives it | date: found_at | newest first; Sort control, remembered (damages)
- `app/admin/expenses/page.tsx:51` Enter an expense without a receipt photo | before: as the read gives it | date: expense_on | newest first; Sort control, remembered (expenses)
- `app/admin/hiring/[id]/page.tsx:128` | before: as the read gives it | date: none | stays: the score, line by line
- `app/admin/hiring/[id]/page.tsx:134` Linked applications | before: as the read gives it | date: created_at | newest first; Sort control, remembered (hiring-linked)
- `app/admin/hiring/page.tsx:84` Calls on ... (...) | before: as the read gives it | date: none | stays: a day's calls by time
- `app/admin/hiring/page.tsx:98` Cancelled: not confirmed | before: as the read gives it | date: cancelled_at | newest first; a short list inside a page, no control
- `app/admin/hiring/page.tsx:109` | before: as the read gives it | date: none | stays: a ranking, best score first
- `app/admin/hiring/page.tsx:130` Interview days | before: as the read gives it | date: none | stays: interview days by date, the next one first
- `app/admin/hiring/page.tsx:191` Applications (...) | before: newest | date: created_at | newest first; Sort control, remembered (hiring)
- `app/admin/incidents/[id]/page.tsx:29` Claim | before: as the read gives it | date: created_at | newest first; Sort control, remembered (incident-claims)
- `app/admin/insurers/Invoices.tsx:23` | before: as the read gives it | date: created_at | newest first; Sort control, remembered (insurer-invoices)
- `app/admin/insurers/[id]/page.tsx:83` Rates by class | before: as the read gives it | date: none | stays: rate table by class
- `app/admin/insurers/[id]/page.tsx:95` History of the rates | before: as the read gives it | date: effective_from | newest first; Sort control, remembered (insurer-rates)
- `app/admin/insurers/[id]/page.tsx:103` Billing by class | before: as the read gives it | date: none | stays: totals by class
- `app/admin/insurers/[id]/page.tsx:112` Charged by class | before: as the read gives it | date: none | stays: totals by class
- `app/admin/insurers/[id]/page.tsx:116` Billing by car | before: as the read gives it | date: none | stays: totals by car
- `app/admin/insurers/[id]/page.tsx:121` Authorized by class and vehicle | before: as the read gives it | date: none | stays: totals by class and car
- `app/admin/insurers/[id]/page.tsx:128` Billing by adjuster | before: as the read gives it | date: none | stays: totals by adjuster
- `app/admin/insurers/[id]/page.tsx:134` Adjusters (...) | before: as the read gives it | date: none | stays: contacts by name
- `app/admin/insurers/[id]/page.tsx:142` A note about ... | before: as the read gives it | date: at | newest first; Sort control, remembered (insurer-contacts)
- `app/admin/insurers/[id]/page.tsx:147` Rates authorized by adjuster | before: as the read gives it | date: none | stays: rate table by adjuster
- `app/admin/insurers/[id]/page.tsx:152` Bookings | before: as the read gives it | date: pickup_at | newest first; Sort control, remembered (insurer-bookings)
- `app/admin/insurers/page.tsx:55` Rate sheet | before: as the read gives it | date: none | stays: rate table by insurer
- `app/admin/insurers/page.tsx:62` Billed by insurer and class | before: as the read gives it | date: none | stays: totals by insurer and class
- `app/admin/insurers/page.tsx:73` By insurer: rates charged and paid | before: as the read gives it | date: none | stays: totals, most billed first
- `app/admin/insurers/page.tsx:82` By adjuster: rates charged and paid | before: as the read gives it | date: none | stays: totals by adjuster
- `app/admin/insurers/page.tsx:90` What each insurer owes | before: as the read gives it | date: none | stays: insurers by name, with totals
- `app/admin/investors/[id]/page.tsx:42` Investments | before: as the read gives it | date: investment_date | newest first; Sort control, remembered (investor-investments)
- `app/admin/investors/[id]/page.tsx:47` Returns | before: as the read gives it | date: return_month | newest first; Sort control, remembered (investor-returns)
- `app/admin/investors/[id]/page.tsx:49` Documents and payouts | before: as the read gives it | date: created_at | newest first; Sort control, remembered (investor-documents)
- `app/admin/investors/[id]/page.tsx:50` Documents and payouts | before: as the read gives it | date: created_at | newest first; Sort control, remembered (investor-payouts)
- `app/admin/investors/documents/page.tsx:29` Add a document | before: the same | date: none | stays: the kinds of document, a fixed order
- `app/admin/investors/documents/page.tsx:33` Add a document | before: the same | date: none | stays: current documents by name, archived ones last
- `app/admin/investors/documents/page.tsx:44` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `app/admin/investors/page.tsx:24` | before: newest | date: created_at | newest first; Sort control, remembered (investors)
- `app/admin/invoices/[number]/page.tsx:72` Lines | before: as the read gives it | date: none | stays: line items of an invoice
- `app/admin/invoices/[number]/page.tsx:84` Payments and receipts | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `app/admin/invoices/[number]/page.tsx:91` Automatic debits | before: as the read gives it | date: debit_on | newest first; a short list inside a page, no control
- `app/admin/invoices/[number]/page.tsx:123` Emails | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `app/admin/invoices/[number]/page.tsx:126` History | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `app/admin/lead-generators/page.tsx:32` People | before: as the read gives it | date: none | stays: one row a person, with totals
- `app/admin/lead-generators/page.tsx:40` Credits | before: as the read gives it | date: signed_at | newest first; Sort control, remembered (lead-generator-credits)
- `app/admin/listings/page.tsx:38` | before: as the read gives it | date: updated_at | usual order: To do: the ones to review or fix first; Sort control, remembered (admin-listings)
- `app/admin/listings/page.tsx:51` Cars on sample photos (...) | before: as the read gives it | date: none | stays: the next handover first
- `app/admin/live/history/[id]/page.tsx:62` Linked records | before: as the read gives it | date: requested_at | newest first; a short list inside a page, no control
- `app/admin/live/history/[id]/page.tsx:72` Other visits from this browser | before: as the read gives it | date: started_at | newest first; a short list inside a page, no control
- `app/admin/live/history/[id]/page.tsx:79` Other visits from this browser | before: the same | date: none | stays: the visit step by step
- `app/admin/live/history/[id]/page.tsx:95` Discount games | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `app/admin/live/history/[id]/page.tsx:100` Chats | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `app/admin/live/history/[id]/page.tsx:103` Chats | before: the same | date: none | stays: a chat reads oldest first
- `app/admin/live/history/[id]/page.tsx:109` Forms | before: as the read gives it | date: last_at | newest first; a short list inside a page, no control
- `app/admin/logs/Audit.tsx:21` | before: as the read gives it | date: at | newest first; Sort control, remembered (data-access-log)
- `app/admin/logs/Audit.tsx:22` | before: as the read gives it | date: at | newest first; Sort control, remembered (audit-log)
- `app/admin/logs/Emails.tsx:28` Blocked addresses | before: as the read gives it | date: created_at | newest first; Sort control, remembered (email-suppressions)
- `app/admin/logs/Emails.tsx:42` | before: as the read gives it | date: created_at | newest first; Sort control, remembered (email-outbox)
- `app/admin/marketing/ads/page.tsx:24` Posted ads | before: as the read gives it | date: posted_on | newest first; Sort control, remembered (ads-postings)
- `app/admin/marketing/channels/page.tsx:34` Channels | before: as the read gives it | date: none | stays: settings: channels by name
- `app/admin/marketing/channels/page.tsx:52` Cars in the feeds | before: as the read gives it | date: none | stays: cars by name
- `app/admin/marketing/listings/page.tsx:82` | before: as the read gives it | date: posted_on | newest first; a short list inside a page, no control
- `app/admin/marketing/recruit/[id]/page.tsx:89` | before: as the read gives it | date: created_at | newest first; Sort control, remembered (recruit-consents)
- `app/admin/marketing/recruit/[id]/page.tsx:96` Calls | before: as the read gives it | date: at | newest first; Sort control, remembered (recruit-calls)
- `app/admin/marketing/recruit/[id]/page.tsx:100` Messages sent | before: as the read gives it | date: at | newest first; Sort control, remembered (recruit-messages)
- `app/admin/marketing/recruit/page.tsx:43` | before: as the read gives it | date: created_at | newest first; Sort control, remembered (recruit-leads)
- `app/admin/marketing/report/page.tsx:43` By channel | before: as the read gives it | date: none | stays: totals by channel
- `app/admin/marketing/report/page.tsx:48` By month | before: as the read gives it | date: month | newest first; Sort control, remembered (marketing-months)
- `app/admin/marketing/social/page.tsx:53` Scheduled posts | before: the same | date: none | stays: the day's drafts by time
- `app/admin/money/commissions/page.tsx:42` Owner commission requests | before: as the read gives it | date: created_at | usual order: the ones waiting for an answer first; Sort control, remembered (owner-commission-requests)
- `app/admin/money/commissions/page.tsx:68` Prices to review | before: as the read gives it | date: at | newest first; Sort control, remembered (price-reviews)
- `app/admin/money/commissions/page.tsx:76` Sourcing claims | before: as the read gives it | date: claim_at | usual order: To do: the longest waiting first; Sort control, remembered (commission-claims)
- `app/admin/money/commissions/page.tsx:85` Commission payments | before: as the read gives it | date: paid_on | newest first; Sort control, remembered (commission-payments)
- `app/admin/money/commissions/page.tsx:91` By person | before: as the read gives it | date: none | stays: one row a person, with totals
- `app/admin/money/commissions/page.tsx:110` | before: as the read gives it | date: month | newest first; Sort control, remembered (commissions)
- `app/admin/money/field-pay/page.tsx:38` Hourly rates | before: as the read gives it | date: none | stays: rate table by person
- `app/admin/money/page.tsx:61` Refunds | before: as the read gives it | date: created_at | newest first; Sort control, remembered (refunds)
- `app/admin/money/page.tsx:71` Deposits | before: as the read gives it | date: created_at | newest first; Sort control, remembered (deposits)
- `app/admin/money/page.tsx:78` Disputes | before: as the read gives it | date: opened_at | newest first; Sort control, remembered (disputes)
- `app/admin/money/page.tsx:85` All payments | before: as the read gives it | date: created_at | newest first; Sort control, remembered (payments)
- `app/admin/overview/page.tsx:74` Requests waiting | before: the same | date: none | stays: the longest waiting first (REQ-109)
- `app/admin/overview/page.tsx:80` Offers awaiting renters | before: as the read gives it | date: expires_at | stays: the offer that runs out first
- `app/admin/overview/page.tsx:85` Pickups today | before: the same | date: none | stays: the day's pickups by time
- `app/admin/overview/page.tsx:90` Returns today | before: the same | date: none | stays: the day's returns by time
- `app/admin/overview/page.tsx:93` Late now | before: the same | date: none | stays: the latest car first
- `app/admin/overview/page.tsx:109` Payments failed | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `app/admin/owner-money/Debits.tsx:86` Fee check: ... | before: as the read gives it | date: none | stays: invoices to correct, no date
- `app/admin/owner-money/Debits.tsx:122` Scheduled and processing (...) | before: as the read gives it | date: debit_on | usual order: the next debit first; Sort control, remembered (debit-upcoming)
- `app/admin/owner-money/Debits.tsx:136` Owners | before: as the read gives it | date: none | stays: one row an owner, with totals
- `app/admin/owner-money/Debits.tsx:154` Paused invoices | before: as the read gives it | date: at | newest first; Sort control, remembered (debit-paused)
- `app/admin/owner-money/Debits.tsx:160` Results | before: as the read gives it | date: at | newest first; Sort control, remembered (debit-recent)
- `app/admin/owner-money/Debits.tsx:169` Run log | before: as the read gives it | date: run_on | newest first; Sort control, remembered (debit-runs)
- `app/admin/owner-money/Debits.tsx:179` Notices sent | before: as the read gives it | date: sent_at | newest first; Sort control, remembered (debit-notices)
- `app/admin/owner-money/Statements.tsx:26` | before: as the read gives it | date: statement_month | newest first; Sort control, remembered (statements)
- `app/admin/owners/[id]/page.tsx:160` Documents | before: as the read gives it | date: created_at | newest first; Sort control, remembered (owner-record-documents)
- `app/admin/owners/[id]/page.tsx:192` Onboarding prep: ... | before: the same | date: none | stays: the owner's cars
- `app/admin/owners/[id]/page.tsx:240` Invoices | before: as the read gives it | date: billing_date | newest first; a short list inside a page, no control
- `app/admin/owners/page.tsx:54` | before: newest first | date: last_at | newest first, sorted in SQL; Sort control, remembered (owner-people)
- `app/admin/owners/page.tsx:54` | before: the same | date: none | stays: sorted on the server by the chosen sort (owner-people)
- `app/admin/owners/rewards/page.tsx:39` To do | before: as the read gives it | date: created_at | usual order: To do: new requests first; Sort control, remembered (owner-rewards-open)
- `app/admin/owners/rewards/page.tsx:65` Owners | before: as the read gives it | date: since | newest first; Sort control, remembered (owner-rewards)
- `app/admin/owners/rewards/page.tsx:74` Shipped and answered | before: as the read gives it | date: created_at | newest first; Sort control, remembered (owner-rewards-done)
- `app/admin/owners/rewards/page.tsx:82` Latest rewards | before: as the read gives it | date: at | newest first; Sort control, remembered (owner-rewards-recent)
- `app/admin/page.tsx:114` Pickups today (...) | before: the same | date: none | stays: the day's pickups by time
- `app/admin/page.tsx:121` Returns today (...) | before: the same | date: none | stays: the day's returns by time
- `app/admin/page.tsx:130` Chauffeur today (...) | before: the same | date: none | stays: the day's chauffeur rides by time
- `app/admin/page.tsx:156` | before: as the read gives it | date: opened_at | newest first; a short list inside a page, no control
- `app/admin/page.tsx:161` | before: the same | date: none | stays: the checks, a fixed order
- `app/admin/page.tsx:171` | before: as the read gives it | date: opened_at | newest first; a short list inside a page, no control
- `app/admin/page.tsx:187` | before: as the read gives it | date: day | newest first; a short list inside a page, no control
- `app/admin/portals/page.tsx:51` Invite a person | before: as the read gives it | date: none | stays: people found by name
- `app/admin/progress/page.tsx:40` | before: as the read gives it | date: none | stays: requirements by number
- `app/admin/renters/ExpiredOfferLeads.tsx:19` Expired offers (...) | before: as the read gives it | date: created_at | newest first; Sort control, remembered (expired-offer-leads)
- `app/admin/renters/[id]/page.tsx:72` Typed into forms | before: as the read gives it | date: at | newest first; Sort control, remembered (renter-captured)
- `app/admin/renters/[id]/page.tsx:75` Bookings | before: as the read gives it | date: pickup_at | newest first; Sort control, remembered (renter-bookings)
- `app/admin/reports/page.tsx:60` Every column of the total | before: as the read gives it | date: none | stays: totals by owner or car
- `app/admin/reviews/page.tsx:34` Ask for a review after a booking with problems? | before: as the read gives it | date: none | stays: bookings with a problem to fix, no date
- `app/admin/reviews/page.tsx:38` | before: as the read gives it | date: created_at | newest first; Sort control, remembered (reviews)
- `app/admin/settings/[section]/page.tsx:175` End dates and reminders | before: as the read gives it | date: created_at | newest first; Sort control, remembered (promo-personal)
- `app/admin/settings/[section]/page.tsx:271` Cars using sample photos (...) | before: as the read gives it | date: none | stays: cars by name
- `app/admin/settings/[section]/page.tsx:280` Library (...) | before: as the read gives it | date: none | stays: settings: photo library
- `app/admin/settings/[section]/page.tsx:325` Index coverage (Search Console sample) | before: as the read gives it | date: day | newest first; Sort control, remembered (seo-coverage-days)
- `app/admin/settings/[section]/page.tsx:336` Indexed share by page family (last 4 weeks) | before: as the read gives it | date: week | newest first; Sort control, remembered (seo-coverage-weeks)
- `app/admin/settings/[section]/page.tsx:341` Car copy (... real cars) | before: as the read gives it | date: none | stays: cars, in the order they need copy
- `app/admin/settings/[section]/page.tsx:347` Landing pages (...) | before: as the read gives it | date: none | stays: pages by kind
- `app/admin/settings/[section]/page.tsx:356` Guides (...) | before: as the read gives it | date: content_updated_at | newest first; Sort control, remembered (seo-articles)
- `app/admin/settings/[section]/page.tsx:434` Recent errors | before: as the read gives it | date: at | newest first; Sort control, remembered (quo-errors)
- `app/admin/settings/[section]/page.tsx:523` Defaults in force | before: as the read gives it | date: none | stays: rate table of fees
- `app/admin/settings/[section]/page.tsx:545` ... on file | before: the same | date: none | stays: settings by name
- `app/admin/settings/[section]/page.tsx:579` ... cards | before: as the read gives it | date: none | stays: cards by issuer
- `app/admin/settings/[section]/page.tsx:592` Prices in force | before: as the read gives it | date: none | stays: price table by class and age
- `app/admin/settings/[section]/page.tsx:600` Where replies go | before: as the read gives it | date: none | stays: settings: reply addresses
- `app/admin/settings/[section]/page.tsx:667` Staff (...) | before: newest | date: created_at | newest first; Sort control, remembered (staff)
- `app/admin/settings/[section]/page.tsx:769` Named in AI answers about an accident (last 12 weeks) | before: as the read gives it | date: week | newest first; Sort control, remembered (ai-answer-weeks)
- `app/admin/settings/[section]/page.tsx:770` AI and search bots on the site (last 7 days) | before: as the read gives it | date: none | stays: totals by bot
- `app/admin/settings/call-helper/page.tsx:42` Greetings | before: as the read gives it | date: none | stays: settings: greetings in the order the helper shows them
- `app/admin/settings/call-helper/page.tsx:47` New situation | before: as the read gives it | date: none | stays: settings: buttons in the order the helper shows them
- `app/admin/settings/call-helper/page.tsx:53` New question | before: as the read gives it | date: none | stays: settings: questions in the order the helper shows them
- `app/admin/settings/call-helper/page.tsx:57` Numbers from the settings | before: as the read gives it | date: none | stays: settings: the facts a text may use
- `app/admin/settings/coverage-affiliate/page.tsx:38` Clicks by place | before: as the read gives it | date: none | stays: totals by place
- `app/admin/settings/coverage-affiliate/page.tsx:42` Clicks by month | before: as the read gives it | date: month | newest first; Sort control, remembered (coverage-months)
- `app/admin/settings/coverage-affiliate/page.tsx:48` What RentalCoverage paid us | before: as the read gives it | date: received_on | newest first; Sort control, remembered (coverage-payments)
- `app/admin/settings/coverage-affiliate/page.tsx:52` Latest clicks | before: as the read gives it | date: at | newest first; Sort control, remembered (coverage-clicks)
- `app/admin/settings/guides/[portal]/page.tsx:29` Who opened this guide | before: as the read gives it | date: last_opened_at | newest first; Sort control, remembered (guide-readers)
- `app/admin/settings/guides/page.tsx:26` Guides | before: as the read gives it | date: none | stays: one row a portal
- `app/admin/settings/guides/page.tsx:36` The guides keep up by themselves | before: as the read gives it | date: started_at | newest first; a short list inside a page, no control
- `app/admin/settings/incorporation-referral/page.tsx:38` Who was referred | before: as the read gives it | date: first_clicked_at | newest first; Sort control, remembered (incorporation-referrals)
- `app/admin/settings/notifications/page.tsx:52` Kinds people can switch | before: as the read gives it | date: none | stays: settings: kinds of notice
- `app/admin/settings/notifications/page.tsx:66` Always sent | before: as the read gives it | date: none | stays: settings: kinds of notice
- `app/admin/settings/notifications/page.tsx:74` People who changed something | before: as the read gives it | date: none | stays: one row a person
- `app/admin/settings/notifications/page.tsx:91` Places watched | before: as the read gives it | date: none | stays: settings: places by name
- `app/admin/settings/partners/[id]/page.tsx:103` | before: as the read gives it | date: none | stays: cars as the partner sees them
- `app/admin/settings/partners/[id]/page.tsx:120` | before: as the read gives it | date: none | stays: cars read from the partner
- `app/admin/settings/partners/[id]/page.tsx:141` | before: as the read gives it | date: created_at | newest first; Sort control, remembered (partner-crm-leads)
- `app/admin/settings/partners/[id]/page.tsx:161` Recent runs | before: as the read gives it | date: started_at | newest first; Sort control, remembered (partner-crm-runs)
- `app/admin/settings/partners/page.tsx:21` Partner companies (...) | before: as the read gives it | date: none | stays: partners by name
- `app/admin/settings/rewards/page.tsx:60` Ways to earn | before: as the read gives it | date: none | stays: settings: ways to earn
- `app/admin/settings/rewards/page.tsx:68` Tiers | before: as the read gives it | date: none | stays: settings: tiers, lowest first
- `app/admin/settings/rewards/page.tsx:74` Perks | before: as the read gives it | date: none | stays: settings: perks by tier
- `app/admin/settings/rewards/page.tsx:84` | before: the same | date: none | stays: the reward due first
- `app/admin/settings/rewards/page.tsx:89` Emails and notices to renters | before: as the read gives it | date: none | stays: settings: notices
- `app/admin/settings/rewards/page.tsx:123` | before: as the read gives it | date: none | stays: settings: tiers, lowest first
- `app/admin/settings/rewards/page.tsx:130` | before: as the read gives it | date: none | stays: the holidays of the year
- `app/admin/settings/rewards/page.tsx:148` Google reviews claimed | before: as the read gives it | date: at | newest first; Sort control, remembered (google-review-claims)
- `app/admin/settings/rewards/page.tsx:165` | before: as the read gives it | date: at | newest first; Sort control, remembered (reward-points)
- `app/admin/settings/terms/page.tsx:40` Versions | before: as the read gives it | date: published_at | newest first; Sort control, remembered (terms-versions)
- `app/admin/settings/terms/page.tsx:48` Who accepted ..., version ... | before: as the read gives it | date: accepted_at | newest first; Sort control, remembered (terms-acceptances)
- `app/admin/settings/usage/page.tsx:60` | before: the same | date: none | stays: the services, a fixed order
- `app/admin/settings/usage/page.tsx:95` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `app/admin/settings/usage/page.tsx:101` Recent alerts | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `app/admin/shift-claims/page.tsx:28` Shift claims | before: as the read gives it | date: claimed_at | usual order: a schedule: the next shift first (decided claims: newest first); Sort control, remembered (shift-claims)
- `app/admin/staff/rewards/page.tsx:44` Staff | before: as the read gives it | date: none | stays: one row a person, with totals
- `app/admin/staff/rewards/page.tsx:58` Used | before: as the read gives it | date: expense_on | newest first; Sort control, remembered (staff-perks-used)
- `app/admin/statements/[id]/page.tsx:55` | before: as the read gives it | date: none | stays: lines of a statement
- `app/admin/statements/[id]/page.tsx:60` ... ... | before: as the read gives it | date: none | stays: lines of a statement
- `app/admin/statements/[id]/page.tsx:63` Owner lines | before: as the read gives it | date: none | stays: lines of a statement
- `app/admin/style-guide/page.tsx:44` Table | before: as the read gives it | date: none | stays: an example
- `app/admin/style-guide/page.tsx:45` Empty state | before: as the read gives it | date: none | stays: an example
- `app/admin/tasks/page.tsx:36` Staff tasks | before: as the read gives it | date: created_at | usual order: To do: what is due first; Sort control, remembered (tasks)
- `app/admin/tolls/[id]/page.tsx:39` Candidates | before: the same | date: none | stays: the best match first
- `app/admin/tolls/page.tsx:26` | before: as the read gives it | date: occurred_at | usual order: To do: the oldest charge first; Sort control, remembered (tolls)
- `app/admin/vehicles/page.tsx:68` | before: as the read gives it | date: none | stays: the fleet by fleet number
- `app/admin/vehicles/samples/page.tsx:26` ... sample car... | before: as the read gives it | date: none | stays: cars by name
- `app/admin/vehicles/tracking/customers.tsx:13` Tracker customers (...) | before: as the read gives it | date: none | stays: one row a customer
- `app/admin/vehicles/tracking/customers.tsx:18` Tracker customers (...) | before: the same | date: none | stays: the trackers in the order added
- `app/admin/vehicles/tracking/page.tsx:54` Trackers (... on cars) | before: as the read gives it | date: last_seen | newest first; Sort control, remembered (trackers-unpaired)
- `app/admin/vehicles/tracking/page.tsx:57` Trackers (... on cars) | before: as the read gives it | date: none | stays: one row a car

## Staff (Sales, CS, Fleet, Finance, Field, Growth)

- `app/staff/cars/page.tsx:53` | before: as the read gives it | date: none | stays: cars that are free, by kind and price
- `app/staff/cars/page.tsx:58` Cars | before: as the read gives it | date: none | stays: cars found by the search
- `app/staff/field/page.tsx:88` Licences to check | before: the same | date: none | stays: the next handover first
- `app/staff/field/page.tsx:101` Also today | before: the same | date: none | stays: the day's jobs by time
- `app/staff/field/page.tsx:108` Before the next shift | before: the same | date: none | stays: the next job first
- `app/staff/field/page.tsx:117` Moving a car | before: as the read gives it | date: started_at | newest first; a short list inside a page, no control
- `app/staff/field/pay/page.tsx:52` Pay statements | before: the same | date: none | stays: the newest pay period first, as SQL gives them
- `app/staff/field/pay/page.tsx:58` Recent hours | before: as the read gives it | date: started_at | newest first; a short list inside a page, no control
- `app/staff/field/referrals/page.tsx:38` Referral fees before October 18, 2026 | before: as the read gives it | date: month | newest first; a short list inside a page, no control
- `app/staff/field/shifts/page.tsx:69` Shift claims | before: the same | date: none | stays: shifts by start time
- `app/staff/field/shifts/page.tsx:80` | before: the same | date: none | stays: shifts by start time
- `app/staff/field/shifts/page.tsx:90` Free to claim | before: the same | date: none | stays: shifts by start time
- `app/staff/field/shifts/page.tsx:95` Free to claim | before: the same | date: none | stays: shifts by start time
- `app/staff/field/shifts/page.tsx:103` Coming up | before: the same | date: none | stays: shifts by start time
- `app/staff/field/shifts/page.tsx:110` | before: the same | date: none | stays: the shift's jobs by time
- `app/staff/field/shifts/page.tsx:129` Money you spent | before: the same | date: none | stays: the ones without a receipt first, then newest first
- `app/staff/listings/page.tsx:31` Listings | before: as the read gives it | date: updated_at | usual order: To do: the ones to review or fix first; Sort control, remembered (staff-listings)
- `app/staff/money/Lists.tsx:24` All payments | before: as the read gives it | date: created_at | newest first; Sort control, remembered (payments)
- `app/staff/money/Lists.tsx:36` Refunds | before: as the read gives it | date: created_at | newest first; Sort control, remembered (refunds)
- `app/staff/money/Lists.tsx:49` Deposits | before: as the read gives it | date: created_at | newest first; Sort control, remembered (deposits)
- `app/staff/money/ToHandle.tsx:39` Failed payments | before: as the read gives it | date: created_at | newest first; Sort control, remembered (failed-payments)
- `app/staff/money/ToHandle.tsx:41` Owner invoices owing | before: the same | date: none | stays: To do: the invoices owing, as the queue gives them
- `app/staff/money/ToHandle.tsx:47` Deposits to take before pickup | before: as the read gives it | date: none | stays: the next pickup first
- `app/staff/money/ToHandle.tsx:48` Deposits due back | before: as the read gives it | date: none | stays: To do: the release due first
- `app/staff/money/ToHandle.tsx:50` Cancellations with a refund to request | before: as the read gives it | date: cancelled_at | newest first; Sort control, remembered (cancellations)
- `app/staff/money/ToHandle.tsx:51` Refunds in progress | before: as the read gives it | date: none | stays: To do: the refund due first
- `app/staff/money/ToHandle.tsx:53` Owner invoices that failed | before: as the read gives it | date: none | stays: To do: the oldest unpaid bill first
- `app/staff/money/ToHandle.tsx:54` Owner statements to prepare | before: as the read gives it | date: none | stays: To do: statements to finish
- `app/staff/my-owner-leads/page.tsx:33` Your leads | before: as the read gives it | date: created_at | newest first; Sort control, remembered (my-owner-leads)
- `app/staff/owner-money/page.tsx:44` Owner statements | before: as the read gives it | date: statement_month | newest first; Sort control, remembered (statements)
- `app/staff/owner-money/page.tsx:61` Owner invoices | before: as the read gives it | date: billing_date | newest first; Sort control, remembered (owner-invoices)
- `app/staff/page.tsx:180` Follow-ups due | before: the same | date: none | stays: the follow-up due first
- `app/staff/page.tsx:225` Every open task | before: as the read gives it | date: created_at | usual order: To do: urgent and due first; Sort control, remembered (staff-queue)
- `app/staff/recruits/page.tsx:27` People you invited | before: as the read gives it | date: applied_at | newest first; Sort control, remembered (recruits)
- `app/staff/reviews/page.tsx:16` To review | before: as the read gives it | date: none | stays: To do: the review due first
- `app/staff/tasks/[id]/page.tsx:41` Notes | before: the same | date: none | stays: a conversation reads oldest first
- `app/staff/today/page.tsx:45` Coming next | before: the same | date: none | stays: the task due first
- `app/staff/tolls/page.tsx:29` | before: as the read gives it | date: occurred_at | usual order: To do: the oldest charge first; Sort control, remembered (tolls)
- `app/staff/turo/page.tsx:24` Trips | before: as the read gives it | date: ends_at | newest first; Sort control, remembered (turo-trips)
- `app/staff/verify/[number]/page.tsx:56` Everything waiting, in one step | before: the same | date: none | stays: the drivers of one booking
- `app/staff/verify/[number]/page.tsx:60` | before: the same | date: none | stays: the pages of one driver's ID
- `app/staff/verify/[number]/page.tsx:71` Other documents | before: the same | date: none | stays: the pages of one driver's ID

## Owner

- `app/owner/account/BankingTab.tsx:23` | before: as the read gives it | date: submitted_at | newest first; a short list inside a page, no control
- `app/owner/documents/page.tsx:47` | before: the same | date: none | stays: the forms to sign, in form order
- `app/owner/documents/page.tsx:57` | before: as the read gives it | date: created_at | newest first; Sort control, remembered (owner-my-documents)
- `app/owner/documents/page.tsx:68` | before: as the read gives it | date: generated_at | newest first; a short list inside a page, no control
- `app/owner/invoices/[number]/page.tsx:104` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `app/owner/page.tsx:170` | before: the same | date: none | stays: the next booking first
- `app/owner/partner/page.tsx:74` Price requests | before: as the read gives it | date: created_at | newest first; Sort control, remembered (owner-partner-requests)
- `app/owner/partner/page.tsx:83` Days not free | before: the same | date: none | stays: days not free, by date
- `app/owner/partner/page.tsx:95` | before: as the read gives it | date: pickup_at | newest first; Sort control, remembered (owner-partner-agreements)
- `app/owner/partner/page.tsx:118` Your VIN list | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `app/owner/partner/page.tsx:122` Your rental agreements | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `app/owner/partner/page.tsx:137` Insurance | before: as the read gives it | date: ends_on | newest first; a short list inside a page, no control
- `app/owner/rewards/page.tsx:74` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `app/owner/rewards/page.tsx:123` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `app/owner/vehicles/RentalHistory.tsx:41` | before: oldest first | date: pickup_at | newest first, sorted in SQL; Sort control, remembered (owner-rental-history)
- `app/owner/vehicles/RentalHistory.tsx:41` | before: the same | date: none | stays: paged and sorted in SQL by the chosen sort (owner-rental-history)
- `app/owner/vehicles/[id]/page.tsx:136` Coming up | before: the same | date: none | stays: the next booking first

## Investor

- `app/investor/documents/FilesTab.tsx:15` | before: as the read gives it | date: created_at | newest first; Sort control, remembered (investor-files)
- `app/investor/documents/StatementsTab.tsx:22` | before: as the read gives it | date: return_month | newest first; Sort control, remembered (investor-statements)
- `app/investor/page.tsx:76` | before: as the read gives it | date: investment_date | newest first; a short list inside a page, no control
- `app/investor/page.tsx:119` | before: the same | date: none | stays: a payment schedule by date
- `app/investor/page.tsx:147` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control

## Renter

- `app/account/bookings/[number]/page.tsx:244` A question from our team | before: the same | date: none | stays: the questions in the order asked
- `app/account/bookings/[number]/page.tsx:316` Drivers | before: the same | date: none | stays: the renter first, then the other drivers
- `app/account/bookings/[number]/page.tsx:329` Changes and extensions | before: as the read gives it | date: requested_at | newest first; a short list inside a page, no control
- `app/account/bookings/[number]/page.tsx:353` Documents | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `app/account/bookings/[number]/page.tsx:356` Documents | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `app/account/bookings/[number]/page.tsx:371` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `app/account/bookings/[number]/verify/page.tsx:78` Before pickup | before: the same | date: none | stays: the renter first, then the other drivers
- `app/account/documents/page.tsx:32` | before: as the read gives it | date: created_at | newest first; Sort control, remembered (renter-documents)
- `app/account/gift-cards/page.tsx:40` Your cards | before: as the read gives it | date: created_at | newest first; Sort control, remembered (renter-gift-cards)
- `app/account/gift-cards/page.tsx:47` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `app/account/gift-cards/page.tsx:58` Gifts you sent | before: as the read gives it | date: created_at | newest first; Sort control, remembered (renter-gifts-sent)
- `app/account/page.tsx:117` | before: as the read gives it | date: pickup_at | newest first; Sort control, remembered (renter-trips)
- `app/account/page.tsx:121` Past trips | before: as the read gives it | date: pickup_at | newest first; Sort control, remembered (renter-trips)
- `app/account/page.tsx:130` Trips where you are a driver | before: as the read gives it | date: pickup_at | newest first; a short list inside a page, no control
- `app/account/rewards/page.tsx:90` Use your points | before: the same | date: none | stays: the codes left to use
- `app/account/rewards/page.tsx:148` | before: the same | date: none | stays: the holidays by date
- `app/account/rewards/page.tsx:157` History | before: as the read gives it | date: at | newest first; Sort control, remembered (renter-points)
- `app/account/trackers/page.tsx:28` My trackers | before: the same | date: none | stays: the trackers in the order added
- `app/account/trackers/page.tsx:35` Alerts | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `app/account/trackers/page.tsx:38` Recent trips | before: as the read gives it | date: started_at | newest first; a short list inside a page, no control

## Referral partner

- `app/partners/portal/[id]/[key]/page.tsx:67` | before: as the read gives it | date: issued_on | newest first; Sort control, remembered (referral-portal-invoices)
- `app/partners/portal/[id]/[key]/page.tsx:77` | before: as the read gives it | date: month | newest first; Sort control, remembered (referral-portal-earnings)

## shared: academy

- `features/academy/ScenePlayer.tsx:140` | before: the same | date: none | stays: a lesson's steps
- `features/academy/ScenePlayer.tsx:141` | before: the same | date: none | stays: a lesson's steps
- `features/academy/ScenePlayer.tsx:143` | before: the same | date: none | stays: the lines of a sum
- `features/academy/ScenePlayer.tsx:150` | before: the same | date: none | stays: a chat reads oldest first

## shared: activity

- `features/activity/ActivityLog.tsx:68` | before: as the read gives it | date: day | newest first; a short list inside a page, no control
- `features/activity/ActivityLog.tsx:71` | before: as the read gives it | date: at | newest first; a short list inside a page, no control

## shared: admin

- `features/admin/ApplicationActions.tsx:80` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/admin/BookingChanges.tsx:111` | before: as the read gives it | date: sent_at | newest first; a short list inside a page, no control
- `features/admin/DateConflicts.tsx:32` | before: the same | date: none | stays: the clash that starts first
- `features/admin/DocumentReview.tsx:122` | before: the same | date: none | stays: the renter first, then the other drivers
- `features/admin/LeavingCard.tsx:25` Leaving and buyouts | before: as the read gives it | date: notice_received_at | newest first; a short list inside a page, no control
- `features/admin/LeavingCard.tsx:28` | before: as the read gives it | date: offered_on | newest first; a short list inside a page, no control
- `features/admin/LegalActions.tsx:20` | before: the same | date: none | stays: the signers of one agreement
- `features/admin/LegalActions.tsx:46` | before: the same | date: none | stays: waiting for a signature
- `features/admin/MasterCalendar.tsx:333` | before: the same | date: none | stays: a day's schedule by time
- `features/admin/MasterCalendar.tsx:369` | before: the same | date: none | stays: a calendar
- `features/admin/MasterCalendar.tsx:383` | before: the same | date: none | stays: a calendar
- `features/admin/MasterCalendar.tsx:387` | before: the same | date: none | stays: a calendar
- `features/admin/MasterCalendar.tsx:391` | before: the same | date: none | stays: a calendar
- `features/admin/OwnerControls.tsx:58` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/admin/OwnerControls.tsx:73` Owner deductions on this booking | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/admin/OwnerForms.tsx:14` | before: as the read gives it | date: uploaded_at | newest first; Sort control, remembered (owner-forms)
- `features/admin/ReferralLinks.tsx:20` Referral links | before: as the read gives it | date: effective_from | newest first; a short list inside a page, no control
- `features/admin/SendChecks.tsx:31` | before: the same | date: none | stays: the overlapping bookings by time
- `features/admin/Similarity.tsx:16` | before: as the read gives it | date: none | stays: cars to compare, no date
- `features/admin/TextAlerts.tsx:22` People | before: as the read gives it | date: none | stays: settings: text templates
- `features/admin/today/TodayBoard.tsx:35` To do | before: the same | date: none | stays: the counts, a fixed order

## shared: admin-call

- `features/admin-call/AdminCall.tsx:49` | before: the same | date: none | stays: a rota by week

## shared: ads

- `features/ads/RecruitCampaigns.tsx:24` | before: as the read gives it | date: created_at | newest first; Sort control, remembered (recruit-campaigns)

## shared: agents

- `features/agents/AgentsPanel.tsx:96` | before: the same | date: none | stays: one job step by step
- `features/agents/AgentsPanel.tsx:181` | before: the same | date: none | stays: the contacts by name
- `features/agents/AgentsPanel.tsx:221` The agents | before: the same | date: none | stays: the roles, a fixed order

## shared: agreements

- `features/agreements/AgreementActions.tsx:105` | before: the same | date: none | stays: one line for each dispute pack of this booking
- `features/agreements/AgreementPanel.tsx:61` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `features/agreements/AgreementWording.tsx:79` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/agreements/BlindSpotBoxesForm.tsx:37` | before: as the read gives it | date: at | newest first; a short list inside a page, no control

## shared: alerts

- `features/alerts/AlertsFeed.tsx:65` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `features/alerts/AlertsFeed.tsx:77` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control

## shared: api-access

- `features/api-access/ApiAccessPage.tsx:47` Keys and connections ( | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `features/api-access/ApiAccessPage.tsx:59` Call log (last 100) | before: as the read gives it | date: at | newest first; a short list inside a page, no control

## shared: auto-reply

- `features/auto-reply/AutoReplies.tsx:22` | before: as the read gives it | date: at | newest first; a short list inside a page, no control

## shared: booking

- `features/booking/RenterOnFile.tsx:27` | before: the same | date: none | stays: the request already open

## shared: booking-files

- `features/booking-files/BookingFiles.tsx:91` | before: the same | date: none | stays: pickup, trip, return
- `features/booking-files/BookingFiles.tsx:95` | before: the same | date: none | stays: the photos in the order taken

## shared: booking-page

- `features/booking-page/BookingCars.tsx:17` | before: the same | date: none | stays: the cars of one rental in turn
- `features/booking-page/BookingPage.tsx:484` The request as sent | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/booking-page/BookingPage.tsx:564` Open tasks | before: as the read gives it | date: none | stays: To do: what is due first
- `features/booking-page/BookingPage.tsx:589` Card payments that failed | before: as the read gives it | date: created_at | newest first; Sort control, remembered (booking-failed-payments)
- `features/booking-page/BookingPage.tsx:605` | before: as the read gives it | date: created_at | newest first; Sort control, remembered (booking-refunds)
- `features/booking-page/BookingPage.tsx:657` Payments | before: as the read gives it | date: created_at | newest first; Sort control, remembered (booking-payments)
- `features/booking-page/BookingPage.tsx:662` Statements | before: as the read gives it | date: issued_at | newest first; Sort control, remembered (booking-statements)
- `features/booking-page/BookingPage.tsx:663` Offers | before: as the read gives it | date: sent_at | newest first; Sort control, remembered (booking-offers)
- `features/booking-page/BookingPage.tsx:669` Change requests | before: as the read gives it | date: created_at | newest first; Sort control, remembered (booking-changes)
- `features/booking-page/BookingPage.tsx:674` Extensions | before: as the read gives it | date: new_return_at | newest first; Sort control, remembered (booking-extensions)
- `features/booking-page/BookingPage.tsx:676` Questions to the renter | before: as the read gives it | date: asked_at | newest first; Sort control, remembered (booking-questions)
- `features/booking-page/BookingPage.tsx:681` Drivers | before: as the read gives it | date: none | stays: the renter, then the other drivers
- `features/booking-page/BookingPage.tsx:693` Documents | before: as the read gives it | date: created_at | newest first; Sort control, remembered (booking-documents)
- `features/booking-page/OverlapNotice.tsx:13` | before: the same | date: none | stays: the overlapping bookings by time

## shared: bookings-now

- `features/bookings-now/BookingsNow.tsx:105` Ended, never closed | before: as the read gives it | date: return_at | newest first; a short list inside a page, no control
- `features/bookings-now/BookingsNow.tsx:117` Coming back | before: the same | date: none | stays: overdue, today, tomorrow
- `features/bookings-now/BookingsNow.tsx:120` Coming back | before: the same | date: none | stays: the car due back first
- `features/bookings-now/OutToday.tsx:34` Going out today | before: new | date: none | stays: late first, then the next pickup first
- `features/bookings-now/OverduePayments.tsx:14` Overdue payments | before: new | date: since | opens on the oldest debt first; Sort control, remembered (overdue-payments)
- `features/bookings-now/BookingsNow.tsx:136` Going out | before: the same | date: none | stays: the next pickup first
- `features/bookings-now/PayPlanCard.tsx:18` Payment plan | before: the same | date: none | stays: a payment plan by due date
- `features/bookings-now/RequestsQueue.tsx:87` | before: the same | date: none | stays: the request that opens to Sales first

## shared: bug-report

- `features/bug-report/views.tsx:19` | before: as the read gives it | date: created_at | newest first; Sort control, remembered (bug-reports)
- `features/bug-report/views.tsx:60` Errors in the browser (..., newest last) | before: the same | date: none | stays: a log step by step

## shared: calendar

- `features/calendar/Calendar.tsx:125` | before: the same | date: none | stays: a calendar
- `features/calendar/Calendar.tsx:137` | before: the same | date: none | stays: a calendar
- `features/calendar/Calendar.tsx:138` | before: the same | date: none | stays: a calendar
- `features/calendar/CalendarSync.tsx:67` | before: the same | date: none | stays: the next event first
- `features/calendar/CalendarSync.tsx:171` Double bookings ( | before: the same | date: none | stays: the clash that starts first
- `features/calendar/CalendarSync.tsx:179` Offers over a trip on another platform ( | before: the same | date: none | stays: the clash that starts first
- `features/calendar/DateRange.tsx:58` | before: the same | date: none | stays: from, then to
- `features/calendar/TuroSync.tsx:167` Turo emails to check ( | before: as the read gives it | date: received_at | stays: the longest waiting first
- `features/calendar/TuroSync.tsx:185` | before: as the read gives it | date: received_at | newest first; a short list inside a page, no control
- `features/calendar/TuroSync.tsx:236` | before: the same | date: none | stays: the trips by date
- `features/calendar/TuroSync.tsx:250` Block on Turo | before: the same | date: none | stays: the days by date
- `features/calendar/TuroSync.tsx:254` | before: the same | date: none | stays: the days by date

## shared: caller

- `features/caller/InsurerCall.tsx:93` Rates ... authorized before | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/caller/RenterNotes.tsx:56` | before: as the read gives it | date: at | newest first; a short list inside a page, no control

## shared: capture

- `features/capture/CapturedContacts.tsx:17` Typed into forms (... not sent) | before: as the read gives it | date: at | newest first; Sort control, remembered (captured-contacts)

## shared: careers

- `features/careers/BookingPicker.tsx:66` | before: the same | date: none | stays: times to pick, by date
- `features/careers/BookingPicker.tsx:70` | before: the same | date: none | stays: times to pick, by date
- `features/careers/admin/AiInterview.tsx:50` | before: as the read gives it | date: none | stays: the score, topic by topic
- `features/careers/admin/DecisionEmails.tsx:40` | before: as the read gives it | date: none | stays: one row a candidate
- `features/careers/admin/InterviewsToday.tsx:15` Interviews today (...) | before: the same | date: none | stays: the day's calls by time

## shared: cars-to-buy

- `features/cars-to-buy/CarsToBuy.tsx:36` By class | before: as the read gives it | date: none | stays: a ranking, most wanted first
- `features/cars-to-buy/CarsToBuy.tsx:39` By make and model | before: as the read gives it | date: none | stays: a ranking, most wanted first

## shared: channel

- `features/channel/ChannelPartners.tsx:57` | before: the same | date: none | stays: the partners by name
- `features/channel/ChannelPartners.tsx:68` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `features/channel/ChannelPartners.tsx:76` Call log (last 100) | before: as the read gives it | date: at | newest first; a short list inside a page, no control

## shared: channel-policy

- `features/channel-policy/ChannelPolicy.tsx:17` Texts and email by message type | before: as the read gives it | date: none | stays: settings: message types, most texts first

## shared: chauffeur

- `features/chauffeur/ChauffeurRequests.tsx:41` Requests (...) | before: as the read gives it | date: service_date | usual order: To do: open requests first, the soonest date first; Sort control, remembered (chauffeur-requests)

## shared: checkins

- `features/checkins/PickTime.tsx:40` | before: the same | date: none | stays: times to pick, by date
- `features/checkins/PickTime.tsx:42` | before: the same | date: none | stays: times to pick, by date
- `features/checkins/Queue.tsx:21` | before: the same | date: none | stays: overdue first
- `features/checkins/Queue.tsx:24` ... (...) | before: the same | date: none | stays: the visit due first
- `features/checkins/Queue.tsx:42` Coming up (...) | before: the same | date: none | stays: the next visit first
- `features/checkins/VisitView.tsx:62` Earlier visits | before: as the read gives it | date: due_on | newest first; a short list inside a page, no control

## shared: comms-match

- `features/comms-match/UnmatchedComms.tsx:51` Calls and texts (...) | before: as the read gives it | date: last_at | newest first; Sort control, remembered (unmatched-threads)
- `features/comms-match/UnmatchedComms.tsx:59` Emails (...) | before: as the read gives it | date: received_at | newest first; Sort control, remembered (unmatched-emails)
- `features/comms-match/UnmatchedComms.tsx` Filed by themselves (...) | date: received_at | newest first; Sort control, remembered (unmatched-filed)

## shared: company-claims

- `features/company-claims/CompanyClaims.tsx:36` | before: as the read gives it | date: on_date | newest first; Sort control, remembered (company-claim-items)
- `features/company-claims/CompanyClaims.tsx:47` Change the claim | before: as the read gives it | date: occurred_on | newest first; Sort control, remembered (company-claims)

## shared: data-checks

- `features/data-checks/DataIssuesCard.tsx:18` ...: data to check (...) | before: the same | date: none | stays: the most urgent first

## shared: deposit-review

- `features/deposit-review/Countdowns.tsx:23` | before: as the read gives it | date: none | stays: the least time left first
- `features/deposit-review/ReviewList.tsx:31` Plates to check | before: the same | date: none | stays: the deposits to look at, as the check gives them
- `features/deposit-review/ReviewList.tsx:33` Plates to check | before: as the read gives it | date: returned_at | newest first; a short list inside a page, no control
- `features/deposit-review/ReviewList.tsx:40` | before: as the read gives it | date: returned_at | usual order: To do: the longest waiting first; Sort control, remembered (deposit-reviews)
- `features/deposit-review/ReviewPage.tsx:82` The checklist | before: as the read gives it | date: none | stays: the checks in the order they are done
- `features/deposit-review/ReviewPage.tsx:97` Tolls and tickets: Finance checks each place | before: as the read gives it | date: none | stays: the places to check, in order
- `features/deposit-review/ReviewPage.tsx:109` Pickup and return, angle by angle | before: the same | date: none | stays: the photos side by side
- `features/deposit-review/ReviewPage.tsx:113` Pickup and return, angle by angle | before: the same | date: none | stays: pickup, then return

## shared: drive-import

- `features/drive-import/DriveImport.tsx:131` Earlier imports | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `features/drive-import/DriveImportPage.tsx:29` Import photos from Drive | before: as the read gives it | date: none | stays: folders by name
- `features/drive-import/DriveImportPage.tsx:33` | before: as the read gives it | date: none | stays: files by folder

## shared: events

- `features/events/EventsAdmin.tsx:21` Event pages | before: as the read gives it | date: none | stays: the events of the year, the next first

## shared: expenses

- `features/expenses/ExpenseEntries.tsx:16` | before: as the read gives it | date: expense_on | newest first; Sort control, remembered (expense-entries)
- `features/expenses/ExpenseMonth.tsx:19` Owed back now | before: as the read gives it | date: none | stays: totals by person
- `features/expenses/ExpenseMonth.tsx:22` By person | before: as the read gives it | date: none | stays: totals by person
- `features/expenses/ExpenseMonth.tsx:24` By category | before: as the read gives it | date: none | stays: totals by category
- `features/expenses/ExpenseMonth.tsx:25` By car | before: as the read gives it | date: none | stays: totals by car
- `features/expenses/ReceiptInbox.tsx:15` Receipts sent in ( | before: as the read gives it | date: received_at | newest first; Sort control, remembered (receipt-inbox)
- `features/expenses/Subscriptions.tsx:27` Subscriptions | before: as the read gives it | date: none | stays: the next renewal first
- `features/expenses/VendorInvoices.tsx:41` Vendor invoices to sort ( | before: as the read gives it | date: invoice_on | newest first; Sort control, remembered (vendor-invoices-review)
- `features/expenses/VendorInvoices.tsx:48` | before: as the read gives it | date: invoice_on | newest first; Sort control, remembered (vendor-invoices)

## shared: field

- `features/field/LicenceReview.tsx:117` | before: the same | date: none | stays: the renter first, then the other drivers

## shared: field-cards

- `features/field-cards/StaffCards.tsx:27` Field staff cards | before: as the read gives it | date: none | stays: one row a person

## shared: field-pay

- `features/field-pay/HoursBoard.tsx:33` Clocked in now | before: as the read gives it | date: started_at | usual order: the longest on shift first; Sort control, remembered (clocked-in)
- `features/field-pay/HoursBoard.tsx:43` Hours of the period | before: as the read gives it | date: started_at | newest first; Sort control, remembered (field-shifts)

## shared: field-portal

- `features/field-portal/FieldCalls.tsx:12` Field applicant calls | before: the same | date: none | stays: the next call first
- `features/field-portal/FinancePanels.tsx:63` Field spending to approve or pay back | before: as the read gives it | date: spent_on | newest first; a short list inside a page, no control
- `features/field-portal/FleetPanels.tsx:25` Field work today: each person's list | before: the same | date: none | stays: the people by name
- `features/field-portal/PrepareProgress.tsx:14` | before: the same | date: none | stays: the steps of one job
- `features/field-portal/StandingShifts.tsx:16` Standing weekly shifts | before: the same | date: none | stays: the weekdays
- `features/field-portal/StandingShifts.tsx:18` Standing weekly shifts | before: the same | date: none | stays: the next dates first
- `features/field-portal/Steps.tsx:139` | before: the same | date: none | stays: the steps of one job

## shared: finance

- `features/finance/BankImport.tsx:71` Import from RBC online banking | before: the same | date: none | stays: the accounts in the file
- `features/finance/BankLines.tsx:21` | before: as the read gives it | date: posted_on | newest first; Sort control, remembered (bank-lines)
- `features/finance/BankLines.tsx:45` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `features/finance/FinanceOverview.tsx:41` Cash position | before: as the read gives it | date: none | stays: one row a bank account
- `features/finance/FinanceOverview.tsx:90` Renter balances overdue | before: as the read gives it | date: none | stays: money owed, the longest overdue first
- `features/finance/FinanceOverview.tsx:101` Insurer invoices unpaid | before: as the read gives it | date: none | stays: money owed, the longest overdue first
- `features/finance/FinanceOverview.tsx:115` Money in and out by month | before: as the read gives it | date: month | newest first; Sort control, remembered (profit-months)
- `features/finance/GeneralInvoices.tsx:46` | before: as the read gives it | date: received_on | newest first; Sort control, remembered (general-invoice-payments)
- `features/finance/GeneralInvoices.tsx:53` Invoices to anyone | before: as the read gives it | date: created_at | newest first; Sort control, remembered (general-invoices)
- `features/finance/InvoicesHub.tsx:31` Owner invoices | before: as the read gives it | date: billing_date | newest first; Sort control, remembered (owner-invoices)
- `features/finance/InvoicesHub.tsx:44` Insurer invoices | before: as the read gives it | date: created_at | newest first; Sort control, remembered (insurer-invoices)
- `features/finance/Unmatched.tsx:125` Recorded by hand | before: as the read gives it | date: received_on | stays: the longest waiting first
- `features/finance/Unmatched.tsx:134` e-Transfer notices set aside | before: as the read gives it | date: sent_at | newest first; a short list inside a page, no control
- `features/finance/Unmatched.tsx:139` Bank deposits not matched | before: as the read gives it | date: posted_on | stays: the longest waiting first

## shared: games

- `features/games/GameLeads.tsx:31` Discount game leads (...) | before: as the read gives it | date: created_at | newest first; Sort control, remembered (game-leads)

## shared: gift-cards

- `features/gift-cards/GiftCardsAdmin.tsx:55` | before: as the read gives it | date: at | newest first; Sort control, remembered (gift-card-history)
- `features/gift-cards/GiftCardsAdmin.tsx:61` | before: as the read gives it | date: created_at | newest first; Sort control, remembered (gift-cards)

## shared: growth

- `features/growth/GrowthHome.tsx:35` Where leads came from | before: as the read gives it | date: none | stays: totals by source
- `features/growth/GrowthHome.tsx:39` Leads by kind | before: as the read gives it | date: none | stays: totals by kind
- `features/growth/GrowthHome.tsx:44` Salespeople | before: as the read gives it | date: none | stays: one row a person, with totals
- `features/growth/GrowthHome.tsx:49` Each car | before: as the read gives it | date: none | stays: a ranking of cars

## shared: guides

- `features/guides/GuideEditor.tsx:67` Chapters | before: the same | date: none | stays: a guide's sections
- `features/guides/GuideEditor.tsx:128` | before: as the read gives it | date: saved_at | newest first; a short list inside a page, no control
- `features/guides/GuideView.tsx:59` | before: the same | date: none | stays: a guide's sections

## shared: handover

- `features/handover/BookedBoard.tsx:13` Booked: open steps (...) | before: the same | date: none | stays: the next pickup first
- `features/handover/HandoverReport.tsx:79` Return charges | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/handover/HandoverReport.tsx:106` Photos ( | before: the same | date: none | stays: the photos in the order taken
- `features/handover/HandoversDue.tsx:29` | before: the same | date: none | stays: by day
- `features/handover/HandoversDue.tsx:31` | before: the same | date: none | stays: the next handover first
- `features/handover/HandoversToday.tsx:16` Check-ins and check-outs today (...) | before: the same | date: none | stays: the day's handovers by time
- `features/handover/MissingHandovers.tsx:22` Missing check-in and check-out (...) | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/handover/OwnerHandoffs.tsx:26` Pickup from owner and return to owner | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/handover/SignNow.tsx:49` | before: the same | date: none | stays: the renter first, then the other drivers

## shared: help

- `features/help/StuckReport.tsx:14` Where people get stuck | before: as the read gives it | date: none | stays: a ranking, most stuck first

## shared: insurance

- `features/insurance/InsuranceList.tsx:51` | before: as the read gives it | date: pickup_at | usual order: To do: the oldest unpaid first, paid ones last; Sort control, remembered (insurance-rentals)
- `features/insurance/InsuranceRental.tsx:128` The car not in the fleet | before: the same | date: none | stays: the cars of one rental in turn
- `features/insurance/InsuranceRental.tsx:149` Versions sent | before: the same | date: none | stays: the newest version first (reversed here)
- `features/insurance/InsuranceRental.tsx:178` Match the invoice number to the booking | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/insurance/InsuranceRental.tsx:208` Emails with the adjuster | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/insurance/InsuranceRental.tsx:215` A note on this rental | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/insurance/InsuranceRental.tsx:230` History | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/insurance/InsuranceRental.tsx:268` | before: as the read gives it | date: at | newest first; a short list inside a page, no control

## shared: investor

- `features/investor/BlendedSchedule.tsx:15` | before: the same | date: none | stays: the investments in the order made
- `features/investor/BlendedSchedule.tsx:21` | before: the same | date: none | stays: a payment schedule by date
- `features/investor/UpdatesView.tsx:30` | before: as the read gives it | date: date | newest first; a short list inside a page, no control
- `features/investor/WhatsNewFeed.tsx:19` | before: as the read gives it | date: date | newest first; a short list inside a page, no control

## shared: investor-model

- `features/investor-model/Sheets.tsx:68` | before: the same | date: none | stays: a projection month by month
- `features/investor-model/Sheets.tsx:140` | before: the same | date: none | stays: a projection month by month
- `features/investor-model/View.tsx:68` | before: the same | date: none | stays: a projection month by month

## shared: kpis

- `features/kpis/Kpis.tsx:13` | before: the same | date: none | stays: weeks across, a chart

## shared: leads-dashboard

- `features/leads-dashboard/LeadDashboard.tsx:33` By source | before: as the read gives it | date: none | stays: totals by source
- `features/leads-dashboard/LeadDashboard.tsx:46` By game | before: as the read gives it | date: none | stays: totals by game
- `features/leads-dashboard/LeadDashboard.tsx:49` By prize | before: as the read gives it | date: none | stays: totals by prize

## shared: lens

- `features/lens/LensPanel.tsx:111` | before: as the read gives it | date: at | newest first; a short list inside a page, no control

## shared: listing

- `features/listing/PhotoStandard.tsx:120` | before: the same | date: none | stays: the cars by name

## shared: live

- `features/live/ChatInbox.tsx:65` | before: the same | date: none | stays: the chat waiting for a person first
- `features/live/ChatInbox.tsx:154` | before: the same | date: none | stays: a chat reads oldest first
- `features/live/ChatInbox.tsx:186` Pages | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/live/ChatWidget.tsx:283` | before: the same | date: none | stays: a chat reads oldest first
- `features/live/LiveVisitors.tsx:195` Hot visitors today | before: the same | date: none | stays: the hottest visitor first
- `features/live/LiveVisitors.tsx:203` Signals in the last 24 hours | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/live/LiveVisitors.tsx:380` | before: as the read gives it | date: at | newest first; a short list inside a page, no control

## shared: live-map

- `features/live-map/LiveMap.tsx:322` Live | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/live-map/LiveMap.tsx:383` | before: the same | date: none | stays: the people on shift
- `features/live-map/LiveMap.tsx:537` | before: the same | date: none | stays: the column the person sorts by

## shared: maintenance

- `features/maintenance/OwnerHistory.tsx:20` Service and maintenance | before: as the read gives it | date: done_on | newest first; a short list inside a page, no control
- `features/maintenance/OwnerHistory.tsx:28` Check-in visits | before: as the read gives it | date: done_on | newest first; a short list inside a page, no control
- `features/maintenance/RecordService.tsx:114` Record a service | before: the same | date: none | stays: the service items, a fixed order
- `features/maintenance/RecordService.tsx:176` | before: as the read gives it | date: pickup_at | newest first; a short list inside a page, no control
- `features/maintenance/Settings.tsx:26` Service items and their intervals | before: as the read gives it | date: none | stays: settings: service items
- `features/maintenance/Settings.tsx:50` | before: as the read gives it | date: none | stays: settings: service rules
- `features/maintenance/Settings.tsx:59` Expense categories that are a service | before: as the read gives it | date: none | stays: settings: categories
- `features/maintenance/Views.tsx:59` | before: the same | date: none | stays: the service due first
- `features/maintenance/Views.tsx:103` Odometer reading | before: as the read gives it | date: none | stays: service items, what is due first
- `features/maintenance/Views.tsx:114` Tires | before: as the read gives it | date: none | stays: tire sets by season
- `features/maintenance/Views.tsx:127` Retire the tire set | before: as the read gives it | date: swapped_on | newest first; a short list inside a page, no control
- `features/maintenance/Views.tsx:132` Service history | before: as the read gives it | date: done_on | newest first; Sort control, remembered (maintenance-records)
- `features/maintenance/Views.tsx:156` Odometer readings | before: as the read gives it | date: read_at | newest first; Sort control, remembered (odometer-readings)

## shared: manual

- `features/manual/ManualMonth.tsx:17` Paid another way, ... | before: as the read gives it | date: received_on | newest first; Sort control, remembered (manual-payments)
- `features/manual/ManualRecords.tsx:84` | before: as the read gives it | date: received_on | newest first; a short list inside a page, no control
- `features/manual/ManualRecords.tsx:169` | before: as the read gives it | date: signed_on | newest first; a short list inside a page, no control
- `features/manual/SignPages.tsx:82` | before: as the read gives it | date: signed_on | newest first; a short list inside a page, no control
- `features/manual/SignRequests.tsx:53` | before: as the read gives it | date: sent_at | newest first; a short list inside a page, no control
- `features/manual/StaffAgreements.tsx:18` | before: the same | date: none | stays: the staff by name

## shared: marketing-emails

- `features/marketing-emails/MarketingEmailsView.tsx:39` Campaigns | before: as the read gives it | date: created_at | newest first; Sort control, remembered (email-campaigns)
- `features/marketing-emails/MarketingEmailsView.tsx:50` Sent in the last 7 days, by email | before: as the read gives it | date: none | stays: totals by email
- `features/marketing-emails/MarketingEmailsView.tsx:58` Marketing emails sent, last 30 days | before: as the read gives it | date: none | stays: totals by email

## shared: marketplace

- `features/marketplace/MarketingView.tsx:155` My listings and log | before: as the read gives it | date: claimed_at | newest first; a short list inside a page, no control
- `features/marketplace/MarketingView.tsx:159` My listings and log | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/marketplace/MarketplaceView.tsx:74` | before: the same | date: none | stays: the next day first
- `features/marketplace/MarketplaceView.tsx:90` The team's listings | before: as the read gives it | date: posted_on | newest first; Sort control, remembered (marketplace-posts)
- `features/marketplace/MarketplaceView.tsx:108` Log | before: as the read gives it | date: at | newest first; a short list inside a page, no control

## shared: meetings

- `features/meetings/MeetingsCard.tsx:25` | before: the same | date: none | stays: the next meeting first
- `features/meetings/MeetingsDesk.tsx:161` My meeting hours | before: the same | date: none | stays: the weekdays
- `features/meetings/MeetingsDesk.tsx:193` Last 30 days | before: as the read gives it | date: starts_at | newest first; a short list inside a page, no control

## shared: messages

- `features/messages/BookingConversation.tsx:27` Emails of this booking | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/messages/BookingConversation.tsx:37` Messages | before: the same | date: none | stays: a chat reads oldest first

## shared: messenger

- `features/messenger/Messenger.tsx:311` | before: as the read gives it | date: pickup_at | newest first; a short list inside a page, no control

## shared: money

- `features/money/BookingEdit.tsx:160` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/money/BookingFees.tsx:103` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/money/BookingMoney.tsx:162` CarmaCars receipt: $ | before: as the read gives it | date: created_at | newest first; Sort control, remembered (booking-money)
- `features/money/BookingMoney.tsx:352` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `features/money/BookingMoney.tsx:447` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `features/money/BookingPeriods.tsx:25` Monthly periods ( | before: the same | date: none | stays: the periods of one rental in turn
- `features/money/BookingTips.tsx:54` Tips | before: as the read gives it | date: paid_at | newest first; a short list inside a page, no control
- `features/money/EtransferReports.tsx:125` | before: as the read gives it | date: reported_at | newest first; a short list inside a page, no control
- `features/money/ExtensionMoney.tsx:44` | before: as the read gives it | date: new_return_at | newest first; a short list inside a page, no control
- `features/money/OwnerUseCharges.tsx:31` Waiting for evidence | before: as the read gives it | date: issued_on | newest first; a short list inside a page, no control
- `features/money/PayLinks.tsx:41` Pay links | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `features/money/PaymentsView.tsx:51` Refunds waiting | before: as the read gives it | date: created_at | newest first; Sort control, remembered (money-refunds)
- `features/money/PaymentsView.tsx:70` Totals by method | before: as the read gives it | date: none | stays: totals by way of paying
- `features/money/PaymentsView.tsx:80` Each day | before: as the read gives it | date: day | newest first; Sort control, remembered (money-days)
- `features/money/PaymentsView.tsx:96` Payments (...) | before: as the read gives it | date: at | newest first; Sort control, remembered (money-in)
- `features/money/Reconciliation.tsx:22` Payout reconciliation | before: as the read gives it | date: paid_on | newest first; a short list inside a page, no control
- `features/money/Reconciliation.tsx:24` ... · ... | before: as the read gives it | date: occurred_at | newest first; Sort control, remembered (reconciliation-items)
- `features/money/RenterEdit.tsx:69` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/money/RenterMerge.tsx:50` Merged records ( | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/money/TipsCard.tsx:22` My tips | before: as the read gives it | date: paid_at | newest first; Sort control, remembered (my-tips)
- `features/money/TipsCard.tsx:45` | before: as the read gives it | date: paid_at | newest first; Sort control, remembered (tips)

## shared: official-forms

- `features/official-forms/OfficialForms.tsx:120` | before: as the read gives it | date: saved_at | newest first; a short list inside a page, no control
- `features/official-forms/OfficialForms.tsx:138` | before: the same | date: none | stays: the forms by code

## shared: old-photos

- `features/old-photos/OldPhotos.tsx:34` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/old-photos/OldPhotos.tsx:70` | before: as the read gives it | date: pickup_at | newest first; a short list inside a page, no control

## shared: onboarding

- `features/onboarding/GovFormEditor.tsx:73` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/onboarding/GovFormEditor.tsx:86` Versions | before: as the read gives it | date: generated_at | newest first; a short list inside a page, no control
- `features/onboarding/GovFormSign.tsx:30` | before: the same | date: none | stays: the forms to sign, in form order
- `features/onboarding/GovSignaturePanel.tsx:35` | before: the same | date: none | stays: the signers of one form
- `features/onboarding/GovernmentForms.tsx:36` | before: the same | date: none | stays: the cars of one owner
- `features/onboarding/GovernmentForms.tsx:46` | before: the same | date: none | stays: the forms needed, a fixed order

## shared: owner

- `features/owner/Blocks.tsx:27` | before: the same | date: none | stays: the steps to join
- `features/owner/Blocks.tsx:88` | before: as the read gives it | date: billing_date | newest first; a short list inside a page, no control
- `features/owner/BookingCards.tsx:64` | before: as the read gives it | date: return_at | newest first; Sort control, remembered (owner-past-bookings)
- `features/owner/BookingCards.tsx:65` | before: the same | date: none | stays: the next pickup, or the car due back, first
- `features/owner/FleetLeaseCard.tsx:23` | before: the same | date: none | stays: the cars on the lease
- `features/owner/MonthToDate.tsx:39` | before: the same | date: none | stays: the owner's cars
- `features/owner/MonthToDate.tsx:42` | before: the same | date: none | stays: the lines of one statement
- `features/owner/MonthToDate.tsx:49` | before: the same | date: none | stays: the trip due back first
- `features/owner/PayoutChoice.tsx:21` | before: the same | date: none | stays: the two choices
- `features/owner/ReferredCars.tsx:15` | before: the same | date: none | stays: the cars by name
- `features/owner/ReferredCars.tsx:25` | before: the same | date: none | stays: the next booking first

## shared: owner-agreements

- `features/owner-agreements/AgreementsChecklist.tsx:21` | before: the same | date: none | stays: the owners by name
- `features/owner-agreements/AgreementsChecklist.tsx:26` | before: the same | date: none | stays: the documents to sign, a fixed order
- `features/owner-agreements/FleetLease.tsx:57` Cars | before: the same | date: none | stays: the cars on the lease

## shared: owner-billing

- `features/owner-billing/CarTerms.tsx:45` Changes and notices | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `features/owner-billing/InvoiceList.tsx:47` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `features/owner-billing/InvoiceList.tsx:61` | before: as the read gives it | date: created_at | newest first; Sort control, remembered (owner-invoice-list)
- `features/owner-billing/MasterInvoice.tsx:37` Invoices on it | before: as the read gives it | date: none | stays: line items of an invoice
- `features/owner-billing/MasterInvoice.tsx:77` History | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/owner-billing/OwnerTerms.tsx:59` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `features/owner-billing/OwnerTermsList.tsx:32` Owner terms | before: as the read gives it | date: none | stays: cars by owner
- `features/owner-billing/TermsPanel.tsx:145` The owner's terms (default for their cars) | before: the same | date: none | stays: the owner's cars

## shared: owner-fees

- `features/owner-fees/FeeBreakdown.tsx:48` | before: as the read gives it | date: at | newest first; a short list inside a page, no control

## shared: owner-money

- `features/owner-money/OwnerMoneyView.tsx:36` | before: as the read gives it | date: date | usual order: invoices to pay first, then the newest; Sort control, remembered (owner-ledger)

## shared: owner-pipeline

- `features/owner-pipeline/Board.tsx:24` | before: the same | date: none | stays: the stages in turn
- `features/owner-pipeline/Board.tsx:27` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `features/owner-pipeline/Board.tsx:49` Owner referral credits | before: as the read gives it | date: created_at | newest first; Sort control, remembered (referral-credits)

## shared: owner-stages

- `features/owner-stages/StageBoard.tsx:18` Owners onboarding | before: the same | date: none | stays: the stages in turn
- `features/owner-stages/StageBoard.tsx:21` Owners onboarding | before: the same | date: none | stays: the car waiting longest first

## shared: partner-invoices

- `features/partner-invoices/PartnerInvoices.tsx:36` | before: as the read gives it | date: received_on | newest first; Sort control, remembered (partner-invoice-payments)
- `features/partner-invoices/PartnerInvoices.tsx:42` Invoices | before: as the read gives it | date: created_at | newest first; Sort control, remembered (partner-invoices)
- `features/partner-invoices/PartnerInvoices.tsx:47` By partner | before: as the read gives it | date: none | stays: totals by partner
- `features/partner-invoices/PartnerInvoices.tsx:49` By claim | before: as the read gives it | date: none | stays: totals by claim

## shared: partner-pages

- `features/partner-pages/PartnerSignups.tsx:21` Sign-ups from the website ( | before: newest | date: created_at | newest first; Sort control, remembered (partner-signups)

## shared: partners-section

- `features/partners-section/Partner.tsx:86` Kickback and payable | before: as the read gives it | date: none | stays: totals by booking, no date
- `features/partners-section/Partner.tsx:96` Cars (...) | before: as the read gives it | date: none | stays: cars by name
- `features/partners-section/Partner.tsx:115` Chauffeur vehicles (...) | before: as the read gives it | date: none | stays: rate table by car
- `features/partners-section/Partner.tsx:127` Payout account (Admins only) | before: as the read gives it | date: none | stays: the account in use first
- `features/partners-section/Partner.tsx:151` Bookings | before: as the read gives it | date: pickup_at | newest first; Sort control, remembered (partner-bookings)
- `features/partners-section/Partner.tsx:101` Statements and payouts | before: as the read gives it | date: statement_month | newest first; Sort control, remembered (partner-statements)
- `features/partners-section/Partner.tsx:103` Statements and payouts | before: as the read gives it | date: created_at | newest first; Sort control, remembered (partner-payouts)
- `features/partners-section/Partner.tsx:155` Documents | before: as the read gives it | date: created_at | newest first; Sort control, remembered (partner-documents)
- `features/partners-section/PartnerPortalCards.tsx:32` Profit this month | before: as the read gives it | date: none | stays: totals by booking, no date
- `features/partners-section/PartnerPortalCards.tsx:55` Invite links | before: as the read gives it | date: created_at | newest first; Sort control, remembered (partner-invites)
- `features/partners-section/PartnerPortalCards.tsx:40` Price requests | before: as the read gives it | date: created_at | usual order: the ones waiting for an answer first; Sort control, remembered (partner-price-requests)
- `features/partners-section/PartnerPortalCards.tsx:30` Cars to review (...) | before: as the read gives it | date: created_at | usual order: To do: the longest waiting first; Sort control, remembered (partner-cars-review)
- `features/partners-section/PartnerPortalCards.tsx:71` Rules for renters | before: as the read gives it | date: none | stays: rules by car
- `features/partners-section/PartnerPortalCards.tsx:103` Files and availability | before: as the read gives it | date: created_at | newest first; Sort control, remembered (partner-files)
- `features/partners-section/PartnerPortalCards.tsx:92` Insurance | before: as the read gives it | date: ends_on | usual order: To do: policies to verify first; Sort control, remembered (partner-policies)
- `features/partners-section/PartnerPortalCards.tsx:97` Days the partner blocked | before: as the read gives it | date: none | stays: the next blocked dates first
- `features/partners-section/PartnerPortalCards.tsx:109` Booking agreements | before: as the read gives it | date: renter_signed_at | newest first; Sort control, remembered (partner-agreements)
- `features/partners-section/Partners.tsx:34` Profit on partner cars we re-rent | before: as the read gives it | date: none | stays: totals by booking, no date
- `features/partners-section/Partners.tsx:31` | before: newest | date: created_at | newest first; Sort control, remembered (partners)
- `features/partners-section/ReferralPartner.tsx:76` Past rentals of the insurer | before: as the read gives it | date: date | newest first; Sort control, remembered (referral-past)
- `features/partners-section/ReferralPartner.tsx:84` Sourcer's commission | before: as the read gives it | date: date | newest first; Sort control, remembered (referral-sourced)
- `features/partners-section/ReferralPartner.tsx:91` Kickbacks | before: as the read gives it | date: month | newest first; Sort control, remembered (referral-earnings)
- `features/partners-section/ReferralPartner.tsx:102` Payments made | before: as the read gives it | date: paid_on | newest first; Sort control, remembered (referral-payouts)
- `features/partners-section/ReferralPartners.tsx:32` Referral partners | before: as the read gives it | date: paid_on | newest first; Sort control, remembered (referral-payouts)
- `features/partners-section/ReferralPartners.tsx:42` | before: as the read gives it | date: month | newest first; Sort control, remembered (referral-ledger)
- `features/partners-section/ReferralPartners.tsx:56` Partners (...) | before: as the read gives it | date: none | stays: one row a partner, with totals

## shared: past-trips

- `features/past-trips/EndedTrips.tsx:60` | before: as the read gives it | date: return_at | newest first; a short list inside a page, no control

## shared: payouts

- `features/payouts/PayoutBoard.tsx:42` | before: as the read gives it | date: created_at | newest first; Sort control, remembered (payouts)
- `features/payouts/PayoutBoard.tsx:61` Partner bank accounts to verify | before: as the read gives it | date: created_at | usual order: To do: the longest waiting first; Sort control, remembered (partner-banks)
- `features/payouts/PayoutRunChart.tsx:37` This run | before: as the read gives it | date: none | stays: one row an owner in the run
- `features/payouts/PayoutRunChart.tsx:40` | before: the same | date: none | stays: the cars of one payout
- `features/payouts/PayoutRunChart.tsx:51` | before: as the read gives it | date: none | stays: one row a person in the run
- `features/payouts/PayoutRunChart.tsx:57` | before: the same | date: none | stays: the lines to check of one payout
- `features/payouts/PayoutRunChart.tsx:63` | before: as the read gives it | date: none | stays: one row a person in the run
- `features/payouts/PayoutRunChart.tsx:66` | before: the same | date: none | stays: the payments of one run by date

## shared: payroll

- `features/payroll/Payroll.tsx:58` | before: as the read gives it | date: none | stays: one row a person in the period
- `features/payroll/Payroll.tsx:81` | before: as the read gives it | date: none | stays: totals of the year by person
- `features/payroll/Payroll.tsx:84` | before: as the read gives it | date: at | newest first; Sort control, remembered (payroll-adjustments)
- `features/payroll/Payroll.tsx:91` Salaries | before: as the read gives it | date: none | stays: one row a person
- `features/payroll/Payroll.tsx:98` Pay periods | before: as the read gives it | date: start | newest first; Sort control, remembered (payroll-periods)
- `features/payroll/Payroll.tsx:115` Pay stubs | before: as the read gives it | date: period_start | newest first; Sort control, remembered (pay-stubs)

## shared: phone

- `features/phone/MyLine.tsx:20` Voicemails | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/phone/PhoneInbox.tsx:52` | before: as the read gives it | date: last_at | newest first; a short list inside a page, no control
- `features/phone/PhoneInbox.tsx:126` | before: the same | date: none | stays: a conversation reads oldest first
- `features/phone/PhoneInbox.tsx:161` On the site | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/phone/PhoneTimeline.tsx:16` | before: the same | date: none | stays: a conversation reads oldest first
- `features/phone/StaffVoicemails.tsx:18` Voicemails left on extensions | before: as the read gives it | date: at | newest first; Sort control, remembered (staff-voicemails)

## shared: phone-gate

- `features/phone-gate/GateReport.tsx:50` By day | before: as the read gives it | date: day | newest first; Sort control, remembered (phone-gate-days)

## shared: portal

- `features/portal/ExtendOffers.tsx:59` | before: the same | date: none | stays: the shortest extension first
- `features/portal/Messages.tsx:21` Messages | before: the same | date: none | stays: a chat reads oldest first
- `features/portal/Notices.tsx:21` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `features/portal/RequestNotes.tsx:22` | before: as the read gives it | date: at | newest first; a short list inside a page, no control

## shared: profit-extras

- `features/profit-extras/OwnerExtras.tsx:20` | before: as the read gives it | date: on_date | newest first; a short list inside a page, no control
- `features/profit-extras/ProfitExtras.tsx:48` By owner | before: as the read gives it | date: none | stays: totals by owner
- `features/profit-extras/ProfitExtras.tsx:50` By car | before: as the read gives it | date: none | stays: totals by car
- `features/profit-extras/ProfitExtras.tsx:54` By car | before: as the read gives it | date: on_date | newest first; Sort control, remembered (kickbacks)
- `features/profit-extras/ProfitExtras.tsx:58` | before: as the read gives it | date: on_date | newest first; Sort control, remembered (repairs)

## shared: promos

- `features/promos/PromoCalendar.tsx:40` Promo calendar | before: as the read gives it | date: none | stays: the promo calendar, the next first

## shared: protection

- `features/protection/ProtectionChange.tsx:106` | before: as the read gives it | date: at | newest first; a short list inside a page, no control

## shared: pulse

- `features/pulse/VisitorPulse.tsx:157` | before: as the read gives it | date: at | newest first; a short list inside a page, no control

## shared: push

- `features/push/PushAlertsCard.tsx:165` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control

## shared: reply-channels

- `features/reply-channels/ReplyChannels.tsx:22` Test the answer path of every channel now | before: the same | date: none | stays: the channels, a fixed order

## shared: request-history

- `features/request-history/BookingExtras.tsx:33` Rideshare documents | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control

## shared: reviews

- `features/reviews/OutsideReviews.tsx:14` Customer reviews received elsewhere | before: as the read gives it | date: received_on | newest first; Sort control, remembered (outside-reviews)
- `features/reviews/ReviewPanel.tsx:53` | before: the same | date: none | stays: the steps in turn
- `features/reviews/ReviewsDashboard.tsx:44` Review requests on hold | before: as the read gives it | date: held_since | usual order: To do: the longest on hold first; Sort control, remembered (reviews-held)
- `features/reviews/ReviewsDashboard.tsx:60` Google reviews | before: as the read gives it | date: reviewed_at | newest first; Sort control, remembered (review-matches)

## shared: sales

- `features/sales/Commissions.tsx:103` Commissions | before: as the read gives it | date: month | newest first; Sort control, remembered (my-commissions)
- `features/sales/RemoteDuties.tsx:109` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/sales/SalesModesAdmin.tsx:29` Sales staff: in person or remote | before: as the read gives it | date: none | stays: one row a person
- `features/sales/SalesOwners.tsx:52` | before: as the read gives it | date: since | newest first; Sort control, remembered (sales-owners)
- `features/sales/SourcedPartners.tsx:17` | before: the same | date: none | stays: the partners by name
- `features/sales/SourcedPartners.tsx:20` Partner commissions: ... | before: as the read gives it | date: date | newest first; Sort control, remembered (sourced-bookings)

## shared: sales-leads

- `features/sales-leads/LeadDuplicates.tsx:29` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `features/sales-leads/LeadList.tsx:20` | before: the same | date: none | stays: sorted in SQL by the chosen sort (leads)
- `features/sales-leads/LeadPage.tsx:46` Also wrote (... merged) | before: as the read gives it | date: received_at | newest first; a short list inside a page, no control
- `features/sales-leads/LeadPage.tsx:53` Live chat | before: the same | date: none | stays: a chat reads oldest first
- `features/sales-leads/LeadPage.tsx:56` Calls and texts | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/sales-leads/LeadPage.tsx:59` Contacts logged | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/sales-leads/LeadPage.tsx:63` Claim history | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/sales-leads/LeadPhone.tsx:61` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/sales-leads/RenterContext.tsx:24` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/sales-leads/RenterContext.tsx:55` Bookings | before: as the read gives it | date: pickup_at | newest first; a short list inside a page, no control
- `features/sales-leads/RenterContext.tsx:63` Earlier leads and requests | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/sales-leads/RenterContext.tsx:64` Earlier leads and requests | before: as the read gives it | date: sent_at | newest first; a short list inside a page, no control
- `features/sales-leads/RenterContext.tsx:65` Earlier leads and requests | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/sales-leads/RenterContext.tsx:70` Messages, calls and texts | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/sales-leads/RenterContext.tsx:76` Notes, reviews, incidents | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/sales-leads/RenterContext.tsx:77` Notes, reviews, incidents | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/sales-leads/pages.tsx:32` | before: as the read gives it | date: last_at | newest first; a short list inside a page, no control

## shared: self-heal

- `features/self-heal/SelfHealView.tsx:37` Fixed in the last 7 days (...) | before: as the read gives it | date: healed_at | newest first; a short list inside a page, no control
- `features/self-heal/SelfHealView.tsx:75` The server | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `features/self-heal/SelfHealView.tsx:92` | before: the same | date: none | stays: one repair step by step
- `features/self-heal/SelfHealView.tsx:132` | before: the same | date: none | stays: the most failures first

## shared: seo

- `features/seo/ActionsView.tsx:34` Goal tracker | before: as the read gives it | date: week | newest first; Sort control, remembered (seo-weeks)
- `features/seo/ActionsView.tsx:38` Best queries | before: as the read gives it | date: none | stays: a ranking, most clicks first
- `features/seo/ActionsView.tsx:39` Best pages | before: as the read gives it | date: none | stays: a ranking, most clicks first
- `features/seo/ActionsView.tsx:42` Shown a lot, clicked little | before: as the read gives it | date: none | stays: a ranking, most views first
- `features/seo/ActionsView.tsx:47` Within reach: queries ranking 5 to 30 | before: as the read gives it | date: none | stays: a ranking, most views first
- `features/seo/ActionsView.tsx:58` Indexing | before: as the read gives it | date: none | stays: totals by sitemap
- `features/seo/CostsAdmin.tsx:20` Page costs | before: as the read gives it | date: none | stays: cost table by kind and make
- `features/seo/CostsAdmin.tsx:46` Car figures | before: as the read gives it | date: none | stays: settings: car facts by make
- `features/seo/GscCard.tsx:60` | before: as the read gives it | date: none | stays: sitemaps with a problem
- `features/seo/GscCard.tsx:67` | before: as the read gives it | date: none | stays: totals by offering
- `features/seo/GscCard.tsx:69` | before: as the read gives it | date: none | stays: a ranking, most clicks first
- `features/seo/GscCard.tsx:70` | before: as the read gives it | date: queued_at | newest first; Sort control, remembered (gsc-queued)

## shared: shared-pages

- `features/shared-pages/BookingsPage.tsx:98` | before: newest first, bookings waiting for payment pinned on top | date: created_at | newest first, sorted in SQL; Sort control, remembered (bookings)
- `features/shared-pages/RentersPage.tsx:46` Renters | before: as the read gives it | date: created_at | newest first; Sort control, remembered (renters)
- `features/shared-pages/RentersPage.tsx:75` Matches | before: as the read gives it | date: none | stays: renters found by the search
- `features/shared-pages/RentersPage.tsx:82` | before: as the read gives it | date: pickup_at | newest first; Sort control, remembered (renter-bookings)

## shared: shift-plan

- `features/shift-plan/PlanWeek.tsx:27` Pickups and returns that need field staff | before: as the read gives it | date: none | stays: the week's jobs by time
- `features/shift-plan/PlanWeek.tsx:43` Add a shift | before: the same | date: none | stays: the week's shifts by time
- `features/shift-plan/PlanWeek.tsx:61` Publish | before: the same | date: none | stays: the week's shifts by time

## shared: social

- `features/social/ContentCalendar.tsx:72` | before: the same | date: none | stays: the next post first
- `features/social/ShortVideo.tsx:111` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/social/SocialQueue.tsx:68` | before: as the read gives it | date: at | newest first; a short list inside a page, no control

## shared: staff-clock

- `features/staff-clock/Timesheet.tsx:23` | before: as the read gives it | date: started_at | newest first; Sort control, remembered (my-timesheet)
- `features/staff-clock/Timesheet.tsx:27` Breaks (the last two weeks) | before: as the read gives it | date: started_at | newest first; Sort control, remembered (my-breaks)
- `features/staff-clock/Timesheet.tsx:47` | before: the same | date: none | stays: the staff by name
- `features/staff-clock/Timesheet.tsx:52` ...: ... | before: as the read gives it | date: started_at | newest first; Sort control, remembered (timesheet-entries)
- `features/staff-clock/Timesheet.tsx:57` By day | before: as the read gives it | date: day | newest first; Sort control, remembered (timesheet-days)
- `features/staff-clock/Timesheet.tsx:62` | before: as the read gives it | date: started_at | newest first; Sort control, remembered (timesheet-breaks)
- `features/staff-clock/Timesheet.tsx:71` | before: as the read gives it | date: started_at | newest first; Sort control, remembered (timesheet-idle)

## shared: staff-onboarding

- `features/staff-onboarding/Approvals.tsx:17` | before: the same | date: none | stays: the longest waiting first (REQ-109)
- `features/staff-onboarding/StaffOnboarding.tsx:18` | before: the same | date: none | stays: the staff by name

## shared: staff-rewards

- `features/staff-rewards/MyRewards.tsx:112` | before: the same | date: none | stays: the days that expire first

## shared: staff-schedule

- `features/staff-schedule/FieldToday.tsx:14` Field staff working today (...) | before: the same | date: none | stays: the day's shifts by time
- `features/staff-schedule/Schedules.tsx:36` My schedule | before: as the read gives it | date: none | stays: the week, day by day
- `features/staff-schedule/Schedules.tsx:42` Today | before: as the read gives it | date: none | stays: today's team, one row a person
- `features/staff-schedule/Schedules.tsx:50` Role schedules | before: as the read gives it | date: none | stays: settings: the usual week by function
- `features/staff-schedule/Schedules.tsx:60` Own schedules | before: as the read gives it | date: none | stays: one row a person

## shared: supply

- `features/supply/ManualRentalForm.tsx:676` | before: the same | date: none | stays: the periods of one rental in turn

## shared: team

- `features/team/CommissionRequests.tsx:17` | before: as the read gives it | date: created_at | usual order: the ones waiting for an answer first; Sort control, remembered (commission-requests)
- `features/team/CommissionRequests.tsx:46` Your team (...) | before: as the read gives it | date: none | stays: one row a person
- `features/team/pages.tsx:25` | before: the same | date: none | stays: the follow-up due first
- `features/team/pages.tsx:39` Your team (...) | before: as the read gives it | date: none | stays: one row a person
- `features/team/pages.tsx:84` Field jobs (last 14 days and next 7) | before: as the read gives it | date: at | newest first; Sort control, remembered (team-jobs)
- `features/team/pages.tsx:89` Hours (last 14 days) | before: as the read gives it | date: from | newest first; Sort control, remembered (team-clock)
- `features/team/pages.tsx:94` Activity (last 20 actions) | before: as the read gives it | date: at | newest first; Sort control, remembered (team-activity)

## shared: tolls

- `features/tolls/Profiles.tsx:70` | before: the same | date: none | stays: the lines as on the bill
- `features/tolls/ReadQueue.tsx:12` Notices read | before: as the read gives it | date: created_at | usual order: To do: notices to check first; Sort control, remembered (toll-reads)
- `features/tolls/ReadQueue.tsx:20` Lines not imported | before: as the read gives it | date: occurred_at | newest first; Sort control, remembered (toll-exceptions)
- `features/tolls/TollReview.tsx:141` | before: the same | date: none | stays: the lines as on the bill

## shared: townhall

- `features/townhall/Townhall.tsx:42` | before: the same | date: none | stays: a rota by week
- `features/townhall/Townhall.tsx:55` Recordings | before: as the read gives it | date: week_of | newest first; a short list inside a page, no control
- `features/townhall/Townhall.tsx:62` Meetings | before: the same | date: none | stays: the next townhall first
- `features/townhall/Townhall.tsx:66` | before: as the read gives it | date: meeting_at | newest first; a short list inside a page, no control
- `features/townhall/Townhall.tsx:74` Attendance | before: the same | date: none | stays: the staff by name
- `features/townhall/Townhall.tsx:82` Social media this week | before: as the read gives it | date: week_of | newest first; a short list inside a page, no control

## shared: tracking

- `features/tracking/CarLocation.tsx:28` Trips in the last | before: as the read gives it | date: started_at | newest first; a short list inside a page, no control
- `features/tracking/CarLocation.tsx:45` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/tracking/FleetTracking.tsx:166` | before: the same | date: none | stays: the booking with the latest trip first
- `features/tracking/TrackerEvents.tsx:45` Tracker events | before: as the read gives it | date: at | newest first; Sort control, remembered (tracker-events)
- `features/tracking/TrackerEvents.tsx:74` Charge ... | before: as the read gives it | date: since | usual order: To do: open flags first; Sort control, remembered (tracker-pound)
- `features/tracking/TrackerEvents.tsx:109` Pound lots (...) | before: as the read gives it | date: none | stays: pound lots by name

## shared: unanswered

- `features/unanswered/Unanswered.tsx:18` | before: as the read gives it | date: none | stays: missed calls first, then the longest wait

## shared: va

- `features/va/FieldJobs.tsx:56` | before: the same | date: none | stays: the next day first
- `features/va/FieldJobs.tsx:78` | before: as the read gives it | date: none | stays: shifts by time, the next first
- `features/va/FieldJobs.tsx:91` Field staff | before: as the read gives it | date: none | stays: one row a person
- `features/va/FieldJobs.tsx:105` Handovers and returns without a job | before: as the read gives it | date: none | stays: jobs to schedule, the next first
- `features/va/FieldJobs.tsx:114` Jobs, next three days | before: as the read gives it | date: none | stays: jobs by time, the next first
- `features/va/FieldJobs.tsx:128` Expiry watch | before: as the read gives it | date: none | stays: To do: what expires first
- `features/va/FieldJobs.tsx:132` Vehicle documents | before: as the read gives it | date: created_at | newest first; Sort control, remembered (fleet-documents)
- `features/va/FleetDay.tsx:27` | before: the same | date: none | stays: the day's work by time
- `features/va/FleetDay.tsx:65` Cars right now | before: the same | date: none | stays: the cars by name
- `features/va/LatePanel.tsx:23` | before: the same | date: none | stays: the steps in turn
- `features/va/LatePanel.tsx:31` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `features/va/QueueHome.tsx:96` Waiting for a reply | before: the same | date: none | stays: the longest waiting first (REQ-109)
- `features/va/SalesBoard.tsx:77` | before: as the read gives it | date: none | stays: today, this week, this month
- `features/va/SalesBoard.tsx:85` Follow-ups due (...) | before: the same | date: none | stays: the follow-up due first
- `features/va/SalesBoard.tsx:92` Deals | before: as the read gives it | date: at | newest first; Sort control, remembered (sales-deals)
- `features/va/Scorecard.tsx:25` By week | before: the same | date: none | stays: weeks across, a chart
- `features/va/TeamSales.tsx:23` Sales in ... | before: as the read gives it | date: none | stays: one row a person, with totals

## shared: vehicle-page

- `features/vehicle-page/VehiclePage.tsx:244` Bookings | before: as the read gives it | date: pickup_at | newest first; Sort control, remembered (car-bookings)
- `features/vehicle-page/VehiclePage.tsx:269` Rate history | before: as the read gives it | date: effective_from | newest first; Sort control, remembered (car-rates)
- `features/vehicle-page/VehiclePage.tsx:276` Fees for this car | before: as the read gives it | date: none | stays: rate table of fees
- `features/vehicle-page/VehiclePage.tsx:282` Protection Plan prices (this car or its class) | before: as the read gives it | date: none | stays: price table by age
- `features/vehicle-page/VehiclePage.tsx:330` Documents | before: as the read gives it | date: created_at | newest first; Sort control, remembered (car-documents)
- `features/vehicle-page/VehiclePage.tsx:443` Documents | before: as the read gives it | date: created_at | newest first; Sort control, remembered (car-files)

## shared: vehicles

- `features/vehicles/PhotoPages.tsx:25` Every page's photo | before: as the read gives it | date: none | stays: cars by name
- `features/vehicles/PhotoPages.tsx:29` | before: as the read gives it | date: none | stays: pages by address
- `features/vehicles/Registration.tsx:73` Documents | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `features/vehicles/VehiclePagesAdmin.tsx:42` Pages | before: as the read gives it | date: none | stays: totals by level
- `features/vehicles/twin.tsx:195` | before: the same | date: none | stays: as the recall source lists them
- `features/vehicles/twin.tsx:330` | before: the same | date: none | stays: the models by name
- `features/vehicles/twin.tsx:347` The | before: the same | date: none | stays: the trims by name
- `features/vehicles/twin.tsx:370` Other trims, places, colours and searches | before: the same | date: none | stays: the trims by name

## shared: visitors

- `features/visitors/FunnelReport.tsx:24` Biggest drop, last 4 finished weeks | before: the same | date: none | stays: weeks across, a chart
- `features/visitors/HistoryRows.tsx:54` | before: the same | date: none | stays: the visit page by page

## shared: web-presence

- `features/web-presence/WebPresence.tsx:22` | before: as the read gives it | date: none | stays: places in the order to do them
- `features/web-presence/WebPresence.tsx:34` Weekly log | before: as the read gives it | date: week_of | newest first; Sort control, remembered (presence-weeks)

## The app's own screens (apps/carmacars-native)

Every other portal page in the app is the website's page, drawn natively, with the same lists, control and saved choice.

- `app/(tabs)/investor.tsx:107` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `app/(tabs)/leads.tsx:38` | before: newest first; choice kept in this browser only | date: created_at | newest first, sorted in SQL; Sort control, remembered (leads)
- `app/(tabs)/trips.tsx:35` Your trips live here | before: as the read gives it | date: pickup_at | newest first; Sort control, remembered (renter-trips)
- `app/account/documents.tsx:50` No documents yet. | before: as the read gives it | date: created_at | newest first; Sort control, remembered (renter-documents)
- `app/account/gift-cards.tsx:48` Your cards | before: as the read gives it | date: created_at | newest first; Sort control, remembered (renter-gift-cards)
- `app/account/gift-cards.tsx:53` Gifts you sent | before: as the read gives it | date: created_at | newest first; Sort control, remembered (renter-gifts-sent)
- `app/account/gift-cards.tsx:84` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `app/account/rewards.tsx:154` History | before: as the read gives it | date: at | newest first; Sort control, remembered (renter-points)
- `app/investor/documents.tsx:41` | before: as the read gives it | date: return_month | newest first; Sort control, remembered (investor-statements)
- `app/investor/documents.tsx:93` | before: as the read gives it | date: created_at | newest first; Sort control, remembered (investor-files)
- `app/owner/documents/index.tsx:83` | before: as the read gives it | date: created_at | newest first; Sort control, remembered (owner-my-documents)
- `app/owner/money.tsx:50` | before: as the read gives it | date: on_date | newest first; a short list inside a page, no control
- `app/owner/money.tsx:72` | before: as the read gives it | date: date | usual order: invoices to pay first, then the newest; Sort control, remembered (owner-ledger)
- `app/owner/partner/index.tsx:66` Price requests | before: as the read gives it | date: created_at | newest first; Sort control, remembered (owner-partner-requests)
- `app/owner/partner/index.tsx:79` Days not free | before: as the read gives it | date: pickup_at | newest first; Sort control, remembered (owner-partner-agreements)
- `app/owner/partner/index.tsx:99` Insurance | before: as the read gives it | date: ends_on | newest first; a short list inside a page, no control
- `app/owner/rewards.tsx:134` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `app/trackers.tsx:42` No trackers yet | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `app/trackers.tsx:43` No trackers yet | before: as the read gives it | date: started_at | newest first; a short list inside a page, no control
- `src/ui/clients/booking/agreements.tsx:242` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `src/ui/clients/booking/agreements.tsx:274` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `src/ui/clients/booking/people.tsx:66` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `src/ui/clients/booking/people.tsx:110` Merged records (...) | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `src/ui/clients/cars/drive-import.tsx:136` Earlier imports | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `src/ui/clients/cars/vehicle.tsx:169` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `src/ui/clients/claims/FinancePanels.tsx:61` Field spending to approve or pay back | before: as the read gives it | date: spent_on | newest first; a short list inside a page, no control
- `src/ui/clients/fleet/TuroSync.tsx:158` Turo emails to check ( | before: as the read gives it | date: received_at | stays: the longest waiting first
- `src/ui/clients/fleet/TuroSync.tsx:175` Last emails (...) | before: as the read gives it | date: received_at | newest first; a short list inside a page, no control
- `src/ui/clients/leads/LeadDuplicates.tsx:31` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `src/ui/clients/leads/LeadPhone.tsx:61` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `src/ui/clients/leads/RenterNotes.tsx:50` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `src/ui/clients/marketing/ChannelPartners.tsx:69` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `src/ui/clients/marketing/ChannelPartners.tsx:80` Call log (last 100) | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `src/ui/clients/marketing/ShortVideo.tsx:94` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `src/ui/clients/marketing/SocialQueue.tsx:81` Log | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `src/ui/clients/money/BookingEdit.tsx:101` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `src/ui/clients/money/BookingFees.tsx:101` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `src/ui/clients/money/EtransferReports.tsx:110` | before: as the read gives it | date: reported_at | newest first; a short list inside a page, no control
- `src/ui/clients/money/ExtensionMoney.tsx:41` Extensions | before: as the read gives it | date: new_return_at | newest first; a short list inside a page, no control
- `src/ui/clients/money/ProtectionChange.tsx:98` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `src/ui/clients/money/Unmatched.tsx:145` e-Transfer notices set aside | before: as the read gives it | date: sent_at | newest first; a short list inside a page, no control
- `src/ui/clients/money/Unmatched.tsx:153` Bank deposits not matched | before: as the read gives it | date: posted_on | stays: the longest waiting first
- `src/ui/clients/money/money-tools.tsx:142` Tips | before: as the read gives it | date: paid_at | newest first; a short list inside a page, no control
- `src/ui/clients/ops/Lens.tsx:134` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `src/ui/clients/ops/LiveVisitors.tsx:141` Signals in the last 24 hours | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `src/ui/clients/owners/CarTerms.tsx:73` Changes and notices | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `src/ui/clients/owners/SignRequests.tsx:48` | before: as the read gives it | date: sent_at | newest first; a short list inside a page, no control
- `src/ui/clients/people/ApplicationActions.tsx:100` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `src/ui/clients/people/GovFormEditor.tsx:67` Changes made by hand (...) | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `src/ui/clients/people/GovFormEditor.tsx:80` Versions | before: as the read gives it | date: generated_at | newest first; a short list inside a page, no control
- `src/ui/clients/people/GuideEditor.tsx:132` Earlier versions (...) | before: as the read gives it | date: saved_at | newest first; a short list inside a page, no control
- `src/ui/clients/people/MeetingsDesk.tsx:182` Last 30 days | before: as the read gives it | date: starts_at | newest first; a short list inside a page, no control
- `src/ui/clients/people/OfficialForms.tsx:176` Earlier mappings (... saved) | before: as the read gives it | date: saved_at | newest first; a short list inside a page, no control
- `src/ui/clients/settings/AlertsFeed.tsx:52` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `src/ui/clients/settings/AutoReplies.tsx:26` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `src/ui/clients/sframe/PushAlertsCard.tsx:171` | before: as the read gives it | date: created_at | newest first; a short list inside a page, no control
- `src/ui/clients/smisc/VisitorPulse.tsx:184` | before: as the read gives it | date: at | newest first; a short list inside a page, no control
- `src/ui/clients/todo/manual.tsx:107` | before: as the read gives it | date: received_on | newest first; a short list inside a page, no control
- `src/ui/clients/todo/manual.tsx:176` | before: as the read gives it | date: signed_on | newest first; a short list inside a page, no control
- `src/ui/clients/trips/BookingsNow.tsx:94` Ended, never closed | before: as the read gives it | date: return_at | newest first; a short list inside a page, no control
- `src/ui/clients/trips/EndedTrips.tsx:68` | before: as the read gives it | date: return_at | newest first; a short list inside a page, no control
