import type { ClientComp } from '../types';
import { HomeAddressForm } from './HomeAddressForm';
import { PayDetails } from './PayDetails';
import { ResignForm } from './ResignForm';
import { MemberTag } from './MemberTag';
import { SignNow } from './SignNow';
import { TaskDone } from './TaskDone';
import { RestoreButton } from './RestoreButton';
import { PackageSignForm } from './PackageSignForm';
import { DataCheckModal } from './DataCheckModal';
import { LicenceChecks, PrimarySwapBox } from './LicenceChecks';
import { DocView } from './DocView';

// REQ-844 slice 3 (staff roles): native counterparts of this area's website client components, by the website's id.
export const CLIENTS: Record<string, ClientComp> = {
  'features/staff/HomeAddressForm.tsx#HomeAddressForm': HomeAddressForm,
  'features/staff/PayDetails.tsx#PayDetails': PayDetails,
  'features/staff/ResignForm.tsx#ResignForm': ResignForm,
  'features/staff-onboarding/MemberTag.tsx#MemberTag': MemberTag,
  'features/staff-onboarding/SignNow.tsx#StaffOnboardingSignNow': SignNow,
  'app/staff/welcome/TaskDone.tsx#TaskDone': TaskDone,
  'app/staff-restore/RestoreButton.tsx#RestoreButton': RestoreButton,
  'features/signing/PackageSignForm.tsx#PackageSignForm': PackageSignForm,
  'features/data-checks/DataCheckModal.tsx#DataCheckModal': DataCheckModal,
  'features/licence/LicenceChecks.tsx#LicenceChecks': LicenceChecks,
  'features/licence/LicenceChecks.tsx#PrimarySwapBox': PrimarySwapBox,
  'features/docs-view/DocView.tsx#DocView': DocView
};
