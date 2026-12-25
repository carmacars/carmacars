# REQ-542, REQ-864, REQ-836, REQ-112, REQ-322, REQ-737: false crash alerts, AI text on the free plan, Google sign-in values

- A renter who closes the card window, a card the bank declined, and another site's script refused by the browser no longer open a high-priority "Website crash" To do (7600). They stay in the error log as noise. Every other card window failure still opens one.
- AI text is answered by the free model while the Cloudflare plan is the free one. Interview scores are not: staff score by hand until the paid plan is back (docs/owner/ai-provider.md).
- The Google client that Connect Google Calendar and Google reviews need was named in the owner guide but no workflow read it. Two repository secrets now reach the server's vault at each deploy.
- 01 Motors: a car on their website whose exact title is on file takes its photos, also when a second car looks alike ("C43 AMG" and "C43 AMG (Black)").
- Field Today shows every onboarding car that still misses its listing photos, up to 50 (7601). It stopped at the 10 oldest, so a newer car was left out.

## Guides
No guide change: no screen changed.

## For admins
- Fewer false "Website crash" To do's: a closed card window or a card the bank declined no longer opens one.
- More partner cars get their photos: a car whose name on the partner's website is exactly the name on file is matched by itself.
## For field
- Today now lists every onboarding car that still needs listing photos, not only the 10 oldest.
