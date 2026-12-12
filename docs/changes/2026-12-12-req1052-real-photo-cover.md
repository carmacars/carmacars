# 2026-12-12: real photos beat a sample cover (REQ-1052, 6600, 6601)

A car with real public photos no longer shows a sample photo as its cover while its Gemini render is pending. Cars whose real photos were all filed as details (Levante, Bentayga) showed a sample cover; now the first real public photo in the standard order leads. The Admin connector gets `photo_resort {vehicle}`: it queues a car's detail photos for the vision sort again and clears photos stuck as queued with no job.

## Guides
No guide change: no screen, button or path changes; a card shows a real photo instead of a sample, and `photo_resort` is a connector tool.

## For Admin
- A car with real public photos shows one of them as the cover on its card and page, never a sample photo, until its studio views are ready.

## For Sales
- Cards of cars whose photos are still being edited show the car's own photo, not a sample.
