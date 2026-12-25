# Plate checks get their turn in the photo queue (REQ-1393)

- Migration 7754: a plate check is now taken in turn with the other photo steps. Extra studio steps come after it. Studio steps keep half of every run.
- Cause: more studio steps were always due than one run takes, so no plate check ran after 7722 went live.
- Test: supabase/tests/99_r41_plates_auto.sql, the claim of 4 with 30 studio steps due.
