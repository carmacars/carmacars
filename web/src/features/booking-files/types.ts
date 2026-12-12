// REQ-987: one row of the booking's gallery, as the database lists it (app.booking_files_list, 6432).
export interface BookingFileRow {
  source: 'upload' | 'report'; id: string; kind: string; stage: string; label: string; mime_type: string; created_at: string;
  amount_cents?: number | null; note?: string | null; uploaded_by_name?: string | null; uploaded_role: string;
  attached_table?: string | null; attached_id?: string | null; can_delete: boolean;
}

/** What a person picks when adding a file. The credit card photo is not offered (card data: held for the privacy officer). */
export const FILE_KINDS: ReadonlyArray<{ kind: string; label: string; money: boolean }> = [
  { kind: 'insurance_slip', label: 'Insurance slip', money: false },
  { kind: 'insurance_policy', label: 'Insurance policy', money: false },
  { kind: 'receipt', label: 'Receipt (car wash, gas, oil change, parking)', money: true },
  { kind: 'ticket_fine', label: 'Ticket or fine', money: true },
  { kind: 'toll', label: 'Toll', money: true },
  { kind: 'damage', label: 'Damage or condition photo', money: false },
  { kind: 'other', label: 'Something else (add a note)', money: false },
];
