// REQ-567: the automated test accounts (verify-...@carmacars.ca and resend.dev inboxes) never show in a live staff list.
// Same test as the database's app.is_test_email (0440).
export const isTestStaffEmail = (email: unknown): boolean => /^verify-[a-z0-9-]+@carmacars\.ca$|@resend\.dev$/i.test(String(email ?? '').trim());
