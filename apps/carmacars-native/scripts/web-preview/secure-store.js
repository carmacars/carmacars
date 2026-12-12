// Web preview only (metro.config.js): expo-secure-store has no web store, so a signed-in preview lost its session on
// every page load. The phone builds use the real keychain store.
const get = (k) => Promise.resolve(globalThis.localStorage?.getItem(k) ?? null);
module.exports = {
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
  getItemAsync: get,
  setItemAsync: (k, v) => Promise.resolve(globalThis.localStorage?.setItem(k, v)),
  deleteItemAsync: (k) => Promise.resolve(globalThis.localStorage?.removeItem(k)),
};
