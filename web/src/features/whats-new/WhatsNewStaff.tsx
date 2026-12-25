'use client';
import { useSyncExternalStore } from 'react';
import { subscribeVoice, voiceState } from '@/features/phone/voice';
import { WhatsNewClient, type WhatsNewProps } from './WhatsNewClient';

/** What's new in the staff portal: the same pop-up, which also waits for the browser's phone (REQ-1303). */
export function WhatsNewStaff(p: WhatsNewProps) {
  return <WhatsNewClient {...p} phase={useSyncExternalStore(subscribeVoice, () => voiceState().phase, () => 'idle')} />;
}
