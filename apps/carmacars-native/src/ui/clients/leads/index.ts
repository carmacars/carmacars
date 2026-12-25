import type { ClientComp } from '../types';
import { BulkAssign } from './BulkAssign';
import { ClaimPace } from './ClaimPace';
import { LeadActions, NextLead } from './LeadActions';
import { LeadHeat } from './LeadHeat';
import { LeadDuplicates } from './LeadDuplicates';
import { LeadPhoneAccessClient, PhoneValueClient } from './LeadPhone';
import { OwnerLeadSteps } from './OwnerLeadSteps';
import { RenterNotes } from './RenterNotes';
import { RenterToggle } from './RenterToggle';

// REQ-842 slice 2: the native counterparts of the website's client components in this area, by the website's id
// (module#Export, the id the screen route sends). Leads: Admin Sales leads, a sales lead, Leads and Renters.
// The lead cards' ticks (input form="sl-bulk" name="ids") are drawn by the screen renderer with LeadPick from ./BulkAssign.
export { BULK_FORM, LeadPick } from './BulkAssign';
export const CLIENTS: Record<string, ClientComp> = {
  'features/sales-leads/LeadActions.tsx#LeadActions': LeadActions,
  'features/sales-leads/LeadActions.tsx#NextLead': NextLead,
  'features/sales-leads/LeadHeat.tsx#LeadHeat': LeadHeat,
  'features/sales-leads/LeadPhone.tsx#PhoneValue': PhoneValueClient,
  'features/sales-leads/LeadPhone.tsx#LeadPhoneAccess': LeadPhoneAccessClient,
  'features/sales-leads/ClaimPace.tsx#ClaimPace': ClaimPace,
  'features/sales-leads/BulkAssign.tsx#BulkAssign': BulkAssign,
  'features/sales-leads/RenterToggle.tsx#RenterToggle': RenterToggle,
  'features/sales-leads/LeadDuplicates.tsx#LeadDuplicates': LeadDuplicates,
  'features/sales-leads/OwnerLeadSteps.tsx#OwnerLeadSteps': OwnerLeadSteps,
  'features/caller/RenterNotes.tsx#RenterNotes': RenterNotes
};
