'use client';
import { useEffect } from 'react';
import { playMoment } from '@/features/motion/moment';

// Delight when the deposit comes back (queue 241): the vault dial turns and opens, once per booking per device. Never
// blocks the page; nothing plays with reduced motion (playMoment returns early).
export function DepositReleasedOnce({ number }: { number: string }) {
  useEffect(() => {
    const k = `cc-vault:${number}`;
    try { if (localStorage.getItem(k)) return; localStorage.setItem(k, '1'); } catch { return; }
    playMoment('vault');
  }, [number]);
  return null;
}
