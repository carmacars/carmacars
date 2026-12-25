import { createContext, useContext } from 'react';

// REQ-1323: in a file of its own, because on an iPhone './system-bar' is system-bar.ios.tsx itself: that file cannot take
// anything from its Android and web twin.
/** How far down the screen its bar reaches: a page that runs on under the bar starts there. 0 where the bar stands above the page. */
export const BarTop = createContext(0);
export const useBarTop = () => useContext(BarTop);
