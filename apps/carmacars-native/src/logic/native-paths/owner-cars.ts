// Site paths of this area that open as native screens at the same path (app/<path>.tsx). REQ-844 slice 4. No imports.
export const OWNER_CARS_PATHS: RegExp[] = [
  /^\/owner$/,
  /^\/owner\/bookings$/,
  /^\/owner\/vehicles$/,
  /^\/owner\/vehicles\/add$/,
  /^\/owner\/vehicles\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  /^\/owner\/not-an-owner$/,
  /^\/list-your-car\/apply$/,
  /^\/list-your-car\/(?!apply$)[a-z0-9]+(?:-[a-z0-9]+)*$/,
];
