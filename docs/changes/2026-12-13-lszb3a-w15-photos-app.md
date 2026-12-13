# Listing photos and the phone app: unfinished requests (REQ-454, REQ-778, REQ-841, REQ-845, REQ-884, REQ-886)

A pass over every listing photo and phone app request. Most were already live and are now marked done with their proof in
docs/owner/requirements.md. This change builds the parts that were missing.

- REQ-886, licence upload stuck on "Uploading": the cause was the wait for the licence read. After the upload, the server
  read the photo (barcode, then OCR, then the server's own model, which can take minutes) before it answered, so the page
  showed "Uploading" the whole time. REQ-1047 fixed this for the renter's own verify page. The additional driver's link and
  the staff upload (booking page, Sign now, field job, and the same screens in the app) still waited. Now each one answers
  as soon as the photo is stored and registered, and the read runs after (driverLicenceCheck, staffLicenceCheck, mobile
  routes link.driverCheck and booking.staffLicenceCheck). A photo the read cannot use still asks for a retake. The driver
  link's photo is also made smaller before it is sent (ID_TARGET_BYTES, as the renter page).
- REQ-845, pull down on a list: the website's list table (features/pull-refresh/lists.ts) now covers Leads, Messages and the
  renter's trips, and the staff portal's To do, Bookings and Cars. In the app, the Leads, Messages and Trips tabs use the
  shared pull-down with the same trays.
- REQ-778, reply from a message alert: an alert about a staff conversation offers Reply on iPhone. The text goes the way
  the conversation screen would send it. If it cannot be sent, the phone says so and opens the conversation on a tap.
- REQ-454, the logo on every car photo: the app's car cards and car page gallery now show the small white mark in the
  corner, as the website does. Logo places today: car cards, the car page gallery, the hero sign and the cover wall of the
  studio photos, documents, the loader and the launch screen.
- REQ-841, the Gemini studio rules: Admin > Listings > Gemini studio lists the rules every view must meet above the views.
- REQ-884, speak instead of typing: the voice button is now on every text field of the check-in and check-out flows (field
  job notes, the tracker reason, the field report, the owner hand-off notes), as well as the ones that had it.

## Guides
No guide change: the screens keep their steps; the voice button and the pull-down tray explain themselves.

## For staff
- A licence photo you upload for a renter no longer keeps you waiting on Uploading. The check runs after.
- In the app, you can reply to a message straight from its alert.
- Pull down on Leads, Messages, Bookings or Cars for search and quick actions.
- Every note box at check-in and check-out has the speak button.

## For renters
- An additional driver's licence photo uploads at once. If it cannot be read, you are asked for a new one.
- Pull down on your trips in the app for quick links.
