import type { Field } from '@/features/admin/Act';

type R = Record<string, unknown> | null;

// REQ-989 (6433): the fields of Admin's rules and insurance forms on a partner's page
export const PARTNER_RULE_FIELDS = (r: R): Field[] => [
  { name: 'min_age', label: 'Minimum renter age (empty: our usual rule)', type: 'number', min: 18, max: 99, value: r?.min_age },
  { name: 'min_licence_years', label: 'Licence held at least (years)', type: 'number', min: 0, max: 50, value: r?.min_licence_years },
  { name: 'deposit_cents', label: 'Deposit', type: 'money', value: r?.deposit_cents },
  { name: 'km_per_day', label: 'Kilometres a day included', type: 'number', min: 50, max: 5000, value: r?.km_per_day },
  { name: 'area', label: 'Where the car may be driven', type: 'text', value: r?.area, wide: true },
  { name: 'extra_documents', label: 'Extra documents the renter brings (one a line)', type: 'textarea', value: Array.isArray(r?.extra_documents) ? (r!.extra_documents as string[]).join('\n') : '' },
  { name: 'cancellation', label: 'Cancellation rules', type: 'textarea', value: r?.cancellation }
];

export const POLICY_FIELDS = (r: R): Field[] => [
  { name: 'insurer', label: 'Insurer', type: 'text', value: r?.insurer, required: true },
  { name: 'policy_number', label: 'Policy number', type: 'text', value: r?.policy_number, required: true },
  { name: 'holder', label: 'Policy holder (empty: the partner)', type: 'text', value: r?.holder },
  { name: 'starts_on', label: 'Starts', type: 'date', value: r?.starts_on },
  { name: 'ends_on', label: 'Ends', type: 'date', value: r?.ends_on, required: true },
  { name: 'coverage', label: 'Coverage', type: 'text', value: r?.coverage, wide: true },
  { name: 'liability_limit_cents', label: 'Liability limit', type: 'money', value: r?.liability_limit_cents },
  { name: 'deductible_cents', label: 'Deductible', type: 'money', value: r?.deductible_cents },
  { name: 'covers_renters', label: 'It covers our renters as drivers', type: 'bool', value: r?.covers_renters }
];
