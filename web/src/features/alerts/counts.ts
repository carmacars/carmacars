// REQ-1366: the window event that tells the top bar's numbers to read again (something was just opened).
export const COUNTS_CHANGED = 'cc:counts';
export const countsChanged = () => window.dispatchEvent(new Event(COUNTS_CHANGED));
