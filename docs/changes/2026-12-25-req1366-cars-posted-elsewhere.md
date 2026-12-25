# A car posted on a partner site reaches us as an owner's car (REQ-1366)

When a person lists a car on a partner site and agrees that it comes to us, the site sends it through the Channel API. It becomes a prospective owner in the owner pipeline with the car, the town and the site it came from. The normal steps follow: Sales talks to the owner, the owner signs, an Admin approves the car. Nothing is published by itself. The site that sent it only reads where the car stands: received, in review, live or closed. It never learns that the person already has an enquiry with us, and our own receipt email does not go to an address a site gives us.

The public car list that partner sites read (/api/public/fleet) is now kept 1 minute instead of 5, so a new car or a new price reaches them within about 2 minutes.

## Guides
No guide change: no guide chapter covers Settings > Channel partners, and the owner pipeline works as before. The partner's setup page is docs/channel-api.md.

## For Admin
- In Settings > Channel partners a key has a new box: Send cars their visitors want to list with us. It is off until you tick it.
## For Sales
- Owner leads can now come from a partner site. The lead's message names the site and the car.
