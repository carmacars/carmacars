'use client';
import { useEffect } from 'react';
import { rememberCar } from './use-list';

/** On a car page: this car goes first in "Recently viewed" in this browser. Draws nothing. */
export function RememberCar({ slug }: { slug: string }) {
  useEffect(() => { rememberCar(slug); }, [slug]);
  return null;
}
