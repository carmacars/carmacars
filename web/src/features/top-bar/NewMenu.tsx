import Link from '@/components/Link';
import { AccountMenu } from '@/components/AccountMenu';
import { newLinks } from './links';

// REQ-976 to 978 (Mahad doc 2 edits 19, 20, 25, 26): "Create invoice", "Record payment", the receipt and a claim always one
// click away: a New menu on the top bar beside Alerts and Menu, for an Admin and for Finance and Fleet staff (what each may do).
const PLUS = <path d="M12 5v14M5 12h14" />;

export function NewMenu({ base, functions = [] }: { base: '/admin' | '/staff'; functions?: readonly string[] }) {
  const links = newLinks(base, functions);
  if (!links.length) return null;
  return (
    <AccountMenu label="New" icon={PLUS} testId="new-menu">
      {links.map((l) => <Link prefetch={false} key={l.href} className="btn btn--quiet btn--sm hd-act" href={l.href} data-testid={`new-${l.key}`}><span className="hd-lbl">{l.label}</span></Link>)}
    </AccountMenu>
  );
}
