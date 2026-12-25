import type { ClientComp } from '../types';
import { CallerPopup } from './CallerPopup';
import { CallInsurerButton, VoiceDock } from './VoiceDock';
import { floating } from '@/ui/screen/overlay';

// REQ-844 slice 3 (sphone): the staff phone and the caller pop-up that every staff and Admin portal page carries.
export const CLIENTS: Record<string, ClientComp> = {
  'features/phone/VoiceDock.tsx#VoiceDock': floating(VoiceDock),
  'features/phone/InsuranceTab.tsx#CallInsurerButton': CallInsurerButton,
  'features/caller/CallerPopup.tsx#CallerPopup': floating(CallerPopup)
};
