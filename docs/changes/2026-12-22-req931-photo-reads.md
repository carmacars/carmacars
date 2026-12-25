# Licence and dashboard photos are read again (REQ-931)

Every AI read of a licence or dashboard photo failed since at least Dec 15: the image model used its whole answer on reasoning and returned nothing. The site now turns that off with the model's own switch, checked on the live server with a test picture. The ops check `ai-check` tests an image read too, so this shows there next time.

## Guides
No guide change: no button, page or path changes.

## For staff
- Licence and dashboard photos fill in their details by themselves again.
