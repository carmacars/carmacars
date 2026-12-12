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
  // REQ-989 (6433): the partner desk, adding cars, and the partner invite link (public: the link's token is the key)
  /^\/owner\/partner$/,
  /^\/owner\/partner\/add$/,
  /^\/partner-invite\/[0-9a-f]{64}$/,
  new RegExp(`^/owner/referral-agreement/${UUID}$`),
];
