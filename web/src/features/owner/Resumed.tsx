'use client';
import { useState } from 'react';

/** "Welcome back" for a draft that was there when the page was opened. The first save refreshes the page, which then has a
 *  draft: a new person is not welcomed back a few seconds after starting (REQ-474). */
export function Resumed({ text }: { text: string | null }) {
  const [first] = useState(text);
  return first ? <p className="pt-note" data-testid="resumed">{first}</p> : null;
}
