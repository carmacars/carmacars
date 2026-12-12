import { Children, type ReactNode } from 'react';

/** Dec 12 (Abbas: "this menu is a mess"): the portal Menu in titled groups (Go to, Create, Help, Account), each a list of
 *  rows like a phone's settings list (core.css .hd-more__group). A group with nothing in it is left out. */
export function MenuGroup({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  if (!Children.toArray(children).length) return null;
  return (
    <div className={`hd-more__group${className ? ` ${className}` : ''}`} role="group" aria-label={title}>
      <p className="hd-more__head" aria-hidden="true">{title}</p>
      {children}
    </div>
  );
}
