// Site paths of this area that open as native screens at the same path (app/<path>.tsx). REQ-844 slice 4. No imports.
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const OWNER_DOCS_PATHS: RegExp[] = [
  /^\/owner\/documents$/,
  new RegExp(`^/owner/documents/form-c/${UUID}$`),
  /^\/owner\/documents\/form-d$/,
  new RegExp(`^/owner/documents/forms/${UUID}/official$`),
  /^\/owner\/documents\/screen\/[ab]$/,
  /^\/owner\/sign$/,
  new RegExp(`^/owner/sign/forms/${UUID}$`),
  new RegExp(`^/owner/sign/schedule/${UUID}$`),
  /^\/owner\/partner-agreement$/,
  new RegExp(`^/owner/referral-agreement/${UUID}$`),
];
