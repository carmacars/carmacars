---
title: A photo changed during its plate check is checked again
date: 2026-12-26
---
A photo changed during its plate check is checked again (REQ-1393, 7836).

- When a photo is made again while its plate check waits, the answer is for the old file and is not used. The photo is now asked about again with its new file. Before, it stayed private for good.
- Test: supabase/tests/99_r41_plates_auto.sql, "made again while its plate check waited".

## Guides

No guide change: the screens and the steps are the same.

## For admins
- A photo changed during its plate check no longer stays hidden: it is checked again by itself.

## For staff
- A photo changed during its plate check no longer stays hidden: it is checked again by itself.
