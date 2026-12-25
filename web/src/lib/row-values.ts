/** The values of a new row: a field left empty is left out, so the database's own default applies. Sent as null, an expense
 *  without HST was refused ("A value is missing"). Settings (one row, sent without a key) keep it:
 *  there an empty value means "cleared". */
const SETTINGS = ['program_settings', 'site_settings', 'fee_defaults', 'finance_model_inputs'];
export const newRowValues = (table: string, values: Record<string, unknown>, key?: string | null): Record<string, unknown> =>
  key || SETTINGS.includes(table) ? values : Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null));
