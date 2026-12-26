# Plan: a suspected theft of card data (REQ-1408)

Use this plan when any of these happens:

- the alert "A payment page changed without a release" that no release or setting explains;
- Airwallex, a bank or a card brand says cards used with us were misused;
- a payer reports a strange card form, or a card stolen right after paying us;
- signs that someone else was in the server, GitHub, Cloudflare or Airwallex.

We never hold card numbers: Airwallex does. The danger is a false form on our page, a stolen key or a stolen sign-in.

## Who does what

| Role | Who | Does |
| --- | --- | --- |
| Lead | The first Admin (owner or co-owner) who sees it | Decides, calls Airwallex, keeps the record |
| Second | The other Admin | Takes over if the lead does not answer in 30 minutes |
| Technical | The person or Claude session the lead asks | Contains, keeps evidence, repairs |
| Staff | Everyone else | Tell an Admin at once; tell customers only what the lead approves |

Names, phone numbers and account numbers are not in this file: the repository is public. They are in Admin > Company
documents. An Admin can be reached day and night by the urgent alerts on the phone.

## First hour

1. **Write down the time in UTC** and what was seen. Keep a line for every step after this: time, who, what.
2. **Stop card payments.** Admin > Settings > Program > Card payments: off. Renters pay by e-Transfer meanwhile.
3. **Keep the evidence.** Save the page as it is served, with its headers, and the rows of `payment_page_checks`. Do not
   delete, restart, update or clean anything first.
4. **If the server itself may be open to someone:** cut it off from the network in the hosting panel, and leave it
   running. Do not sign in to it, do not change its passwords and do not switch it off: that destroys traces. Take a
   snapshot if the panel offers one.
5. **If a key or a sign-in may be stolen:** from a clean device, cancel the Airwallex API key, sign everyone out of
   Airwallex, Cloudflare and GitHub, and change those passwords. Note the times.
6. **Tell Airwallex at once**, by phone or its help chat and in writing: what was seen, since when, which payments may be
   touched. Airwallex is our acquirer and brings in the card brands and banks.

## First three days

7. **Card brands.** Ask Airwallex in writing whether it reports to Visa, Mastercard and American Express for us or we do.
   Visa's rule: a report and a written incident report within 3 calendar days, sent to Visa and to the acquirer
   ([What To Do If Compromised](https://www.visa.ca/content/dam/VCOM/regional/na/canada/run-your-business/documents/What_To_Do_If_Compromised_Oct2019.pdf)).
   Follow the procedure each brand gives.
8. **Investigator.** If a brand asks for a PCI Forensic Investigator, one is hired within 5 business days, from the PCI
   Council's list. It is a purchase: an Admin decides.
9. **Privacy law.** If there is a real risk of significant harm to people, report to the Privacy Commissioner of Canada and
   tell the people affected as soon as feasible
   ([guidance](https://www.priv.gc.ca/en/privacy-topics/business-privacy/privacy-breaches-at-your-business/gd_pb_201810/)).
   A record of every breach is kept for two years, also when no one had to be told.
10. **Police and a lawyer.** Report the crime to the local police. Ask a lawyer before any public statement.
11. **Customers.** The lead approves one plain message: what happened, which dates, what we did, what to do (watch the
    statement, ask the bank for a new card). Staff add nothing to it.

## Repair and reopen

12. Find the cause. Compare the live files with the release (`payment_page_checks`, GitHub history, the Cloudflare audit log).
13. Build a clean server from this repository (`infra/vps/CUTOVER.md`) rather than cleaning the old one. Restore the
    database from the last backup made before the break-in ([backups.md](../backups.md)). Keep the old disk for the
    investigator.
14. Make every key new: Airwallex, its webhook secret, Cloudflare, email, the database and the deploy key.
15. Turn cards on again only when the payment page check is good, one real payment has worked, and Airwallex agrees.
16. The site itself goes on while cards are off: bookings, messages and e-Transfer do not need the card form. If the whole
    site is down, use [runbook-outage.md](../runbook-outage.md).

## Afterwards and every year

- Within two weeks: write what happened and add the check or rule that would have caught it sooner.
- Once a year, before the PCI form is signed: both Admins read this plan, check the contacts in Company documents, and walk
  through steps 1 to 6 on paper. The date is noted there.
