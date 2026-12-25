/** The door an Admin-named step of the app goes through (the website's features/admin/door.tsx). The app's shared screens
 *  (booking review, calendar, car change) name the Admin's; a person who is staff and not an Admin gets the assistant's,
 *  where va_do and va_read check the function's own allow-list. Everyone else meets the Admin's own check. REQ-1323. */
export const doorOf = (kind: string, roles: { admin?: boolean; va?: string | null } | null): 'va' | 'admin' =>
  (kind === 'admin' || kind === 'preview') && !!roles?.va && !roles.admin ? 'va' : 'admin';
