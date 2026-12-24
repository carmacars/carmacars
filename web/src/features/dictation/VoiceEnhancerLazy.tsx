'use client';
// REQ-1190: the Speak buttons load in the browser only, after the page; kept out of the server bundle of every Admin
// and staff page (train 4z15: the Worker bundle went 0.4 MiB over its 58 MiB budget with them in both layouts)
import dynamic from 'next/dynamic';

export const VoiceEnhancerLazy = dynamic(() => import('./VoiceEnhancer').then((m) => m.VoiceEnhancer), { ssr: false });
