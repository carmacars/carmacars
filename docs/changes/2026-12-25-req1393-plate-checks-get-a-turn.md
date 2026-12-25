---
title: Plate checks get their turn in the photo queue
date: 2026-12-25
---
Plate checks get their turn in the photo queue (REQ-1393, 7754).

- A plate check is now taken in turn with the other photo steps. Extra studio steps come after it. Studio steps keep half of every run.
- Cause: more studio steps were always due than one run takes, so no plate check ran after 7722 went live.
- Test: supabase/tests/99_r41_plates_auto.sql, the claim of 4 with 20 studio steps due.

## Guides

No guide change: the screens and the steps are the same.

## For admins
- New photos no longer wait behind the studio pictures for their plate check.

## For staff
- New photos no longer wait behind the studio pictures for their plate check.
