# The chat button no longer takes the page down in older browsers (REQ-1059)

Browsers without `:has()` (Chrome before 105, Firefox before 121) refuse a whole selector that uses it. The chat button searched for
the page's controls with one, so every public page with the chat button showed the error page there. It no longer uses `:has()`.

## Guides
No guide change: no screen changed.

## For renters
- The website opens again in older phone browsers.
