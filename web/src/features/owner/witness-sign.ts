import type { EsignReady } from '@/features/signing/types';

// Form C and Form D signed on screen (REQ-790): the input shared by WitnessSignForm and the signWitnessForm action.
// A plain module so the server action can use ownerStepsHint (a 'use client' module exports only references).
export type WitnessForm = 'C' | 'D';
export interface WitnessSignInput { esign: EsignReady; witnesses: string[]; statement: string; initials?: string; acknowledgments?: string[] }
export const ownerStepsHint = (form: WitnessForm) => `the code, the reading, ${form === 'C' ? 'the initials, ' : ''}the consents and the signature`;
