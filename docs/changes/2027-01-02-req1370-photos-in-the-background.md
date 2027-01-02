# REQ-1370: four more places send photos in the background

Listing photos, the check-in visit checklist, a field job's checklist and the files on a booking made the person wait for each upload. Now a pick returns at once, on the website and in the app. Submit, Save the visit and Done wait for the photos by themselves and use only what arrived. A job checklist's photo step and the app's check-in visit also take photos from the camera roll.

Field check-out: Complete the return waits for the cleanliness video too; before, a return finished while the video was sending was saved without it.

Messages: Send works while a file attaches. The words go with the last file as soon as it has arrived; if it does not arrive they come back to the box. Words typed meanwhile are no longer lost.

The app, both check-ins, the accident report, messages (photos, files and voice notes), fee evidence, a claim's lines, an owner's documents, owner handoffs, onboarding photos, old photos and registrations: files are kept on the phone at once and sent in the background. Check in, the check-out save, an owner handoff and a message wait for them by themselves. The accident report goes at once with what has arrived; the rest joins it. Old photos and registrations go on when the app is closed and opened again. A refused file is named with Try again and Remove it; a save that did not go through shows at the top of every screen.

A file sent again after a lost answer is attached once: the listing photos, the files on a booking and every file the app sends carry a key, and the server answers a repeated key as it did the first time (the table `handover_saves`, no new migration). Two tries at the same moment run one after the other: the second waits and gets the first's answer.

A failing or busy website no longer counts as a refusal: the app tries again by itself, and one such photo does not hold the others. A save never goes without a photo that was still being added, or that waited on the phone for more than 14 days; it says so instead. Closing a save that was refused keeps its photos on the form. A file that was refused is named on every screen of the app. The check-in visit and a job say Saved or Done when their photos have arrived.

## Guides
No guide change: the buttons and the steps are the same; only the waiting is gone.

## For Field
- Job checklists and check-in visits: add your photos and go on; they send by themselves and the job is saved when they arrive.
- Check-out: finish at once after adding the cleanliness video; it is saved when the video has arrived.

## For Fleet
- Listing photos send in the background: press Submit at once and it goes when the photos have arrived.
- In the app, old photos, registrations and owner handoff photos send by themselves, also after a lost signal.

## For Owner
- Your car's listing photos send in the background: you can go on while they upload.
- In the app, your documents, onboarding photos and message attachments send in the background too.

## For Renter
- In the app, pick all your check-in photos at once; press Check in when you like and it sends once they have arrived.
- In the app, send an accident report at once: photos still sending join it when they arrive.
- Messages: press Send while a photo is attaching; your words go with it when it has arrived.

## For Admin
- Messages: press Send while a file is attaching; your words go with it when it has arrived.
- In the app, fee evidence and claim files send in the background; one that is refused says why, with Try again.
