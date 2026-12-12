'use client';
import Link from '@/components/Link';
import { AccountMenu } from '@/components/AccountMenu';
import type { CreateLink } from './links';

// REQ-984: the Create button of the Admin and staff top bar (features/top-bar/links.ts ADMIN_CREATE, staffCreate).
export function CreateMenu({ links }: { links: CreateLink[] }) {
  if (!links.length) return null;
  return (
    <AccountMenu label="Create" icon="plus" testId="create-menu" className="hd-wide">
      {links.map((l) => <Link prefetch={false} key={l.href} className="btn btn--quiet btn--sm hd-act" href={l.href} data-testid={`create-${l.label.toLowerCase().replace(/\W+/g, '-')}`}><span className="hd-lbl">{l.label}</span></Link>)}
    </AccountMenu>
  );
}
