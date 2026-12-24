# Investor decks as PDFs, and two options described as the agreement has them (REQ-311, REQ-478)

`node web/scripts/investor-decks.mjs --out <dir>` makes the pitch deck and the platform feature deck as PDFs, from the slides of the investor portal, for Investors > Documents. The feature words, which the monthly investor video also uses, no longer describe things that are built but not on yet: Apple Wallet, a card reader, expense cards for field staff and reading Turo trip emails. They come back when they are on.

Investors choose between two options (the owner, Dec 24). Option 1 now says what the Investment Agreement says: a fixed yearly percentage, $20,000 minimum, nothing earned in the first 6 months. Option 2, the profit share, says it is not open yet: it needs its own agreement first. The deck, Home, Live sheets, the workbook, its PDF and the app read the same words. Migration 7568 publishes the guide text.

## Guides
`investor/your-investments`, `investor/the-investor-deck` and `admin/the-investor-deck` give the two options in the new words.

## For investors
- The two investment options now say when returns start, the smallest amount, and that the profit share is not open yet.

## For admins
- The investor deck, Live sheets and their downloads describe both investment options the way the agreement does.
- The monthly investor video describes only features that are switched on today.
