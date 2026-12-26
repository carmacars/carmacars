import type { GenerateRequest } from '../llm/types.ts';

/** The purpose each text task is recorded with (server_ai_served, provider_calls). */
export const TASK_PURPOSE: Record<GenerateRequest['task'], string> = {
  listing_draft: 'draft_copy', guide_rewrite: 'guide_rewrite', chat: 'chat', car_copy: 'seo_car', seo_page: 'seo_page', article: 'seo_article',
  turo_email: 'turo_email', phone_draft: 'phone_draft', phone_summary: 'phone_summary',
  interview_followup: 'interview_followup', interview_score: 'interview_score', faq_reply: 'faq_reply', value_estimate: 'car_value',
  intent_read: 'intent_enrich', claim_read: 'claim_read', translate: 'translate', etransfer_judge: 'etransfer_judge'
};

/** REQ-732: purposes a person is waiting for (a visitor, staff, a renter at a screen). They go first in the AI's
 *  queue; everything else (listing photos, summaries, scoring, copy, guides) is background work and waits its turn. */
export const PERSON_PURPOSES: ReadonlySet<string> = new Set(['chat', 'etransfer_judge', 'faq_reply', 'staff_assistant', 'phone_draft', 'dash_read', 'licence_read', 'permit_read',
  'vin_read', 'plate_detect', 'toll_read', 'claim_read', 'receipt_read', 'agreement_fields', 'interview_followup', 'colour_read', 'guide_review', 'bug_report_transcribe']);
