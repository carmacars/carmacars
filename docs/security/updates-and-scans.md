# Security updates, outside scans and new providers (REQ-1408)

The written process behind PCI DSS 6.3.1, 6.3.3, 11.3.2, 11.3.2.1, 12.8.3 and 12.8.4. A rule here counts as in place on
the PCI form only after it has been followed once and the record exists. Records name open weaknesses, so they are kept
privately in Admin > Company documents, never in this public repository.

## Once a month, and at once when a serious weakness is in the news

1. Read the sources: Ubuntu security notices, GitHub's advisory database (`npm audit --omit=dev` in `web/` reads it), the
   release and security pages of every image named in `infra/vps/**/docker-compose.yml`, and the Canadian Centre for
   Cyber Security's alerts.
2. List what touches a version we run, and give each one a rank:

| Rank | When | Installed within |
| --- | --- | --- |
| Critical | CVSS 9.0 or more, or already used in attacks, and reachable from outside | 7 days |
| High | CVSS 7.0 to 8.9, or critical but not reachable from outside | 30 days |
| Medium | CVSS 4.0 to 6.9 | 90 days |
| Low | The rest | With the next update |

3. Install: Ubuntu's security updates install themselves each day; a restart that they need is planned the same month.
   Packages and images are raised in a release; Docker is upgraded by hand (`infra/vps/CUTOVER.md`).
4. Keep the record: the date, the sources read, what was found, its rank, and the date it was installed.

## Outside scans

- If our card processor requires them, an Approved Scanning Vendor from the PCI Council's list scans the site at least
  once every three months, and again after a significant change (a new server, a new address, a new payment page setup).
- Whatever fails the scan is repaired and scanned again until it passes. Each report is kept.

## Providers that can touch card payments

- Before a new one is used: what it can reach, its current PCI DSS Attestation of Compliance for the service we would
  use, and its written responsibility for card data. An Admin approves, and it joins the list in
  [payment-pages.md](payment-pages.md).
- Once every 12 months: the same documents again for every provider on that list, with the date. A certificate that ran
  out, or does not cover our service, is followed up with the provider and written on the PCI form as it is.
