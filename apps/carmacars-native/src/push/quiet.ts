// REQ-1306: while a customer holds the device (customer tablet mode) no staff alert shows over the app or in its list.
let quiet = false;
export const isQuiet = () => quiet;
export const setQuiet = (on: boolean) => { quiet = on; };
export const showAlert = async () => ({ shouldShowBanner: !quiet, shouldShowList: !quiet, shouldPlaySound: !quiet, shouldSetBadge: false });
