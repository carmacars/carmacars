// Site paths of this area that open as native screens at the same path (app/<path>.tsx). REQ-844 slice 4. No imports.
export const OWNER_MONEY_PATHS: RegExp[] = [
  /^\/owner\/money$/,
  /^\/owner\/statements$/,
  /^\/owner\/statements\/[0-9A-Za-z-]{1,40}$/,
  /^\/owner\/payouts$/,
  /^\/owner\/invoices$/,
  /^\/owner\/invoices\/[A-Za-z]{2,4}-[0-9]{1,10}$/,
  /^\/owner\/banking$/,
  /^\/owner\/rewards$/,
];
