'use client';
import NextLink from 'next/link';
import { usePathname } from 'next/navigation';
import { forwardRef, type ComponentProps } from 'react';
import { samePageHash, staysOnPage } from '@/lib/nav/same-page';

// The site's one Link (Release 27): next/link, except that a link to the page you are on (a tab, a filter, a page of
// results, a sort: only the search parameters change) does not scroll back to the top. A link to another page does, as
// before. Every file imports this instead of next/link (the lint rule and nav.test.ts keep it so); pass scroll to decide
// by hand. REQ-864 (BR-478): a link that only adds a #hash to the page you are on scrolls to that part and puts the cursor
// in its first control on every click (a repeat click used to do nothing).
const Link = forwardRef<HTMLAnchorElement, ComponentProps<typeof NextLink>>(function Link({ scroll, href, onClick, ...rest }, ref) {
  const path = usePathname();
  return <NextLink ref={ref} href={href} scroll={scroll ?? (staysOnPage(href, path) ? false : undefined)} {...rest}
    onClick={(e) => {
      onClick?.(e);
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const id = samePageHash(href, window.location);
      const el = id ? document.getElementById(id) : null;
      if (!el) return;
      e.preventDefault();
      if (window.location.hash !== `#${id}`) window.history.replaceState(window.history.state, '', `#${id}`);
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const first = el.querySelector<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]');
      (first ?? el).focus({ preventScroll: true });
    }} />;
});
export default Link;
