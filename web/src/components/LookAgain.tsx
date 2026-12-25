'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** For a part of the page that is still being made: reads the page again by itself, every 5 seconds for one minute. */
export function LookAgain({ times = 12 }: { times?: number }) {
  const router = useRouter();
  useEffect(() => {
    let left = times;
    const t = setInterval(() => { if (left-- <= 0) clearInterval(t); else if (!document.hidden) router.refresh(); }, 5000);
    return () => clearInterval(t);
  }, [router, times]);
  return null;
}
