---
title: Plates covered automatically on every new photo
date: 2026-12-25
---
Plates covered automatically on every new photo (REQ-1393, 7722, guides 7723).

- Our own server finds the plates (infra/vps/web/rembg: POST /api/plates, in the background remover's container). No paid or outside service. The two models (MIT and Apache 2.0) are downloaded and checked while the image is built.
- Our own cars: the plate step of the listing worker uses it again. Partner cars: each new photo is covered right after it is copied, and again every five minutes while any is waiting.
- A cover keeps at most 5 by 2 blocks of the plate, whatever its size, in the automatic cover and in the editor.
- A photo keeps its EXIF turn when our details are written into it, and is turned upright when it is made again.
- Deploy: the carmacars-rembg image is built again (new tag). If the finder is down, photos wait and nothing is blocked.

## Guides

`admin/fleet-and-listings` and `va/fleet` (published by 7723).

## For admins
- Plates on new photos are blurred automatically again, on partner cars too.

## For staff
- Plates on new photos are blurred automatically again. Check only the photos that still show "Plate not checked".
- New phone photos no longer show on their side.
