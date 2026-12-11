import type { ReactNode } from 'react';

// REQ-158 (Nov 28, the owner: "None of the buttons under account even work ... those buttons shouldn't be hidden like
// that"): in Admin and staff the account items (the assistant, What's new, the guide, Guide me, Report a bug, Sign out)
// are their own buttons under the top bar, not a list behind the Account icon. A phone: one or two rows of equal
// buttons, the icon above the word (`perRow` a row at most). A desktop: the rail's grid of three, the words shown.
// The other portals keep the Account menu (components/AccountMenu.tsx).
export function PortalTools({ children, perRow = 6 }: { children: ReactNode; perRow?: 4 | 6 }) {
  return <div className={`hd-tools hd-tools--${perRow}`} role="group" aria-label="Account" data-testid="account-tools">{children}</div>;
}
