# Reel: 10 design tips for better UI/UX (REQ-846)

- Asked: Dec 10 21:11 Toronto. Owner sent https://www.instagram.com/reel/DgwJeJExB-u/ with no text. Tips read: 1 pulse to confirm, 2 expand the same element, 3 crossfade icons with blur, 4 rubber band past the edge, 5 reveal with masks, 6 stage the focus, 7 Fitts's law. Tips 8 to 10 could not be read (login wall).
- Already in the kit: 1 (feedback.css success morph), 2 (car card photo becomes the car page photo, motion-kit.css mo-car-hero; menus and dialogs grow from the trigger, runtime.ts popIn), 3 (IconSwap, used in EtransferPay and CardPausedNote), 4 (mo-rubber), 7 (k-hit, 44px).
- Added: 5 `.mo-reveal` (clip wipe, motion-allowed only), 6 blur behind every modal dialog (off under Pause animations). Used in the Change protection dialog (preview line, card block).
- Open: tips 8 to 10; `k-hit` is used by one control only, so small controls elsewhere do not yet get the 44px area.
- Test: web/src/portable/motion/feedback.test.ts

## Guides

No guide change: the reveal and the blur behind dialogs are visual only; no step or label changes.
