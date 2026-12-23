# A bounced email no longer raises a site alert (REQ-914)

On December 7 the site mailed "Site alert: Emails, 6 emails failed in the last hour". Those were marketing emails to addresses that no longer work; the site was sending normally. The alert now counts only emails the site could not send, or that wait more than 15 minutes.

## Guides
No guide change: no button, page or path changes.

## For admins
- The "Emails" site alert no longer counts emails that bounced. It means the site has trouble sending.
