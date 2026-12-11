// Site paths of this area that open as native screens at the same path (app/<path>.tsx). REQ-844 slice 4. No imports.
const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const INVESTOR_PATHS: RegExp[] = [
  /^\/investor$/,
  /^\/investors$/,
  /^\/investor\/(deck|documents|guide|model|no-access|profile|sign|statements|updates)$/,
  new RegExp(`^/investor/(sign|statements)/${ID}$`)
];
