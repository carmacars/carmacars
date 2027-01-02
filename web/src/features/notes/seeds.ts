// REQ-824: the starting posts of the quiet blog, written by hand (the source files are the posts themselves). Added to the database
// on the daily tick by the kit's syncSeedTexts; a post an Admin unpublished stays unpublished. Checked by notes.test.ts.
export const NOTE_SEEDS: Record<string, string> = {
  'from-request-to-keys-what-happens-in-between': `---
title: "From request to keys: what happens in between"
description: "What a renter sees between sending a CarmaCars request and driving away: the price offer, the agreement, the licence checks and the handover."
topic: request-to-keys
persona: desk
tags: booking
date: 2026-12-06T12:00:00Z
---
Most people expect renting a car to start with a payment screen. Ours starts with a request, and sending one costs nothing. You pick a car, say when you want it and where, and that's all we need to begin.

## The part where we reply

A person at CarmaCars reads the request and answers with a price. That price is an offer. It doesn't hold the car, which surprises some renters, so it's worth saying twice: until you've accepted and signed, the car stays available to anyone else who asks.

We do it this way on purpose. Prices depend on the dates, the pickup place and whether you want the car brought to you, and a number shown before we've looked at all that tends to be wrong. Better to look first and quote once.

## Signing, and the checks that come with it

If the offer suits you, you sign the rental agreement online. Nobody has to print anything or come in to hold a pen.

Then come the licence checks. For every driver we need a photo of the licence, front and back, plus a selfie of that driver holding it. People sometimes ask why we're asking this early and not at the counter. It's simple: if something's wrong with a photo, you'd rather hear it on Tuesday night from your couch than on Friday morning with a car waiting and a friend idling outside. We go through it in more detail in a separate note on [the licence photo and selfie](/notes/why-we-ask-for-a-licence-photo-and-a-selfie).

## Handover

The car is handed to the renter, in person, and only to the renter. We look at the original licence, not just the photo. Then we walk around the car together and make the condition report, with photos, and you sign it too. It takes a few minutes, and it's the reason the end of a rental is rarely a debate.

## What we leave out

There's no "someone will call you back" step in the middle, and nobody tries to sell you extras you didn't ask about. If you wanted the car delivered, you said so in the request, and the price already reflected it. If you didn't, you pick it up from us.

None of this is clever. It's a request and a reply, then a signature, then photos at both ends. We like it because each step is short and each one can be explained in a sentence, which means that when something does go sideways there's only a small place to look for the cause.

If you're renting for the first time, the only advice we'd add is to send the request a little earlier than feels necessary. Everything above can happen in one evening, but it goes more smoothly when nobody's racing a pickup time, and a relaxed handover is a better start to a trip than a rushed one.
`,
  'packing-a-rental-for-a-weekend-away': `---
title: "Packing a rental for a weekend away"
description: "Planning space, timing and the odd extra for a short trip in a rental car, including what is easier to borrow for two days than to buy."
topic: weekend-away
persona: road
tags: travel, gear, stays
date: 2026-12-06T12:00:00Z
---
Two bags, a cooler and a stroller sounds like a normal Friday. Put it all in one trunk and it's a puzzle, and the person who's best at puzzles is usually the one who's already late. A little planning before you pick the car saves most of that.

## Start with the stuff, not the car

Most people choose a car by how it looks and then discover what fits. It works better the other way around. Lay out what's coming with you, even if only in your head: how many people, how many bags, anything awkward. Then choose the size of car. A bigger one costs a bit more per day, but a trunk lid that won't shut costs you the whole trip's mood.

If you're going past the edge of the city, think about the back seat too. Soft bags can ride there. A hard case can't, unless you enjoy it sliding into someone's ankle on every corner.

## Where the keys change hands

You don't have to come to us. The car can be delivered to an address or an airport, or you can pick it up at our location, whichever suits the start of your trip. For a weekend away, we'd lean toward delivery when you're loaded up with luggage, since carrying four bags across a parking lot is nobody's idea of a holiday start.

Tell us which when you send the request and the price will reflect it.

## When the weekend gets longer

It happens a lot. The weather's good, the conversation's good and nobody wants to leave. A trip can be extended from the booking, anywhere from 1 hour to 1 month, as long as the car is available for those dates. So don't book a week out of fear you'll want it. Book what you need, and extend if the trip asks for it.

## Borrow what you'll use twice, and book a bed

Some things are only worth having for two days: a roof box, a pair of bikes, camping chairs for a campfire you'll sit at once. Buying them is wasteful and storing them is worse. Before you spend money, it's worth a look at [renting gear from neighbours](https://ajar.rent/), since that's the whole idea of Ajar, a marketplace where people rent things from each other.

If the plan is a town a couple of hours north, the car is only half of it. Booking a place for the night is the other half, and a short-term rental in Ontario is often easier to line up early than late. [Boook](https://boook.ca/) rents properties for short stays, and it's one place to see what's available around your dates before the good ones go.

Load heavy things low and toward the middle, keep what you'll need on the road within reach, and do one slow walk around the car before you pull out. Most of the stress of a trip is front-loaded into the first twenty minutes. If those go quietly, the rest takes care of itself.
`,
  'why-we-ask-for-a-licence-photo-and-a-selfie': `---
title: "Why we ask for a licence photo and a selfie"
description: "The licence photo and selfie we need before pickup, why we ask early, and what still happens at the counter when you collect the car."
topic: licence-photos
persona: desk
tags: verification
date: 2026-12-06T12:00:00Z
---
It's the one step in the process that makes people pause. You've found a car, you've seen the price, and then we ask for a photo of your licence and a photo of you holding it. Fair enough to wonder why.

## What we ask for

For every driver on the rental we need two things. The first is a photo of the licence, front and back. The second is a selfie of that driver holding the licence. Every driver, not only the person booking, because anyone who might sit behind the wheel is covered by the same rules.

The selfie is there to tie the card to the face. A licence photo on its own tells us what a licence looks like. It doesn't tell us who's holding it.

## Why before pickup

We could leave all of it for the counter, and some companies do. We don't, for a plain reason: a problem found at the counter is a problem with a clock on it.

Say the photo is blurry, or a corner is covered by a thumb, or the licence turns out to have expired last month. If we find that on Tuesday night, you fix it with your phone in two minutes. If we find it at pickup, someone has taken the morning off, a friend is driving you there, and the whole plan is wobbling. Early checks are kinder than late ones.

## What still happens at pickup

The photos don't replace the real thing. When you collect the car we check the original licence in person, and the car is handed only to the renter. So the early check is about getting the paperwork sorted. The handover is still a person looking at a person.

## What makes a photo easy to accept

Take the photo in daylight, flat on a table, with all four edges in the frame. Put the licence beside a window, not under a lamp, because glare is the most common reason a photo gets sent back. For the selfie, hold the card next to your face so both are in the shot, and look at the camera like you'd look at a passport officer. Keep the licence flat in your hand and not bent, since a curved card bends the lines of text and the small print is where photos most often fail. If your first try is dark or blurry, take a second one straight away, because you'll see the problem faster than we can describe it.

That's all there is to it. It takes a couple of minutes. The reason we make a point of explaining it is that a step with no explanation feels like suspicion, and this one isn't. It's the sort of check that lets the rest of the rental stay quick, and it's why most of the waiting happens before pickup day and not on it.
`,
  'why-we-photograph-the-car-twice': `---
title: "Why we photograph the car twice"
description: "The condition report at pickup and the check at return: what we photograph, who signs, and how the two sets of photos settle questions before they start."
topic: condition-report
persona: road
tags: handover
date: 2026-12-06T12:00:00Z
---
Picture a cold Saturday morning. You've just taken the keys, the heater's still thinking about it, and a person with a tablet is crouched by your front bumper taking photos of a scratch you hadn't noticed. That's us, and it's deliberate.

## What happens at pickup

Before you drive off we make a condition report together. We walk around the car, photograph each side and anything that's already marked, and write it down. Then you sign it, and so do we. You're not signing to say the car is perfect. You're signing to say this is how it looked when it left.

It's a slightly awkward few minutes, because nobody enjoys inspecting a car in a parking spot with the engine running. But those minutes are the whole point. A scratch that's on the report is just a scratch. A scratch that isn't on the report becomes an argument later, and arguments about who caused a mark are miserable for everyone.

## What happens at return

When the car comes back we do the same walk, with you there. We look at the kilometres, the fuel or the charge, how clean it is, whether all the keys came back, and whether there's any new damage. Then we compare what we see with the pickup photos.

Most returns are boring. The photos match, the fuel's right, the keys are in your hand, and you're on your way in a few minutes. That's the outcome we're aiming for every time.

## The odd case

Sometimes damage doesn't show up at the return. A low bumper scrape can hide in the shadow of a parking garage, and some marks only appear in daylight or after a wash. When that happens we tell you afterwards, and because both sets of photos exist, the conversation is about pictures and not about memory.

Nobody likes hearing that something's been found. It's still far easier to hear when the evidence is two clear photos and not somebody's mood.

## Why both ends matter

A report made only at pickup tells you how the car started but not how it finished. A check made only at return has nothing to compare against. Either one alone is half a story. Together they're a before and an after, and the gap between the two is the only part anyone needs to talk about.

It also keeps us honest. We can't quietly decide that a mark was new if the pickup photo shows it sitting there, and you can't quietly decide it was always there if the photo shows clean paint. Both sides get the same picture, which is the main reason it works.

The report isn't a trap and it isn't paperwork for its own sake. It's the one record that keeps a good rental from turning into a disagreement, and it only works if it's made at both ends.
`,
};
