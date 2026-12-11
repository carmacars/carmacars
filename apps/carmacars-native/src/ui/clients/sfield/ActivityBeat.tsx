import { useEffect } from 'react';
import { DeviceEventEmitter } from 'react-native';
import type { ClientComp } from '../types';

// web/src/features/staff-clock/ActivityBeat.tsx TrackingSignal: the clock card tells the inactivity tracker at once when the
// person clocks in or out or starts or ends a break. Draws nothing; the app's tracker listens for TRACKING_EVENT.
export const TRACKING_EVENT = 'cc-va-tracking';
type Signal = { tracking: boolean; nudgeMinutes: number };

export const TrackingSignal: ClientComp<Signal> = ({ p }) => {
  useEffect(() => { DeviceEventEmitter.emit(TRACKING_EVENT, { tracking: p.tracking, nudgeMinutes: p.nudgeMinutes }); }, [p.tracking, p.nudgeMinutes]);
  return null;
};
