# REQ-1093: one alert for one event (Dec 12)

Migration 6678. Abbas asked what was wrong in the alerts log. Two alerts repeated for a single event.

## What it does
- A licence has two sides; both uploads made a "Licence to review" alert. Now one alert per booking per hour.
- A visitor writing several lines in a live chat made one "Live chat: X wrote" alert per line. Now one per chat per 10 minutes.

## For Admin
- Fewer duplicate alerts: one "Licence to review" per booking and one live-chat alert per chat.

## For Sales
- A chat that keeps writing alerts you once, then again after 10 quiet minutes.

## Guides
No guide change: no button or path changes.
