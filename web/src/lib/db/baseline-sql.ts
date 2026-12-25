// The baseline of the folded migrations as one text, for the tests that hold a list or a wording in the code to what the
// database has (REQ-790). A migration after the baseline is read by its own name.
import { readFileSync } from 'node:fs';
const read = (name: string) => readFileSync(new URL(`../../../../supabase/migrations/${name}`, import.meta.url), 'utf8');
export const BASELINE_SQL = ['0001_baseline_schema.sql', '0002_baseline_data.sql', '0003_baseline_rules.sql'].map(read).join('\n');

/** One function of the baseline, whole: from its CREATE line to the end of its body. '' when the baseline has none. */
export function baselineFn(name: string): string {
  const at = BASELINE_SQL.indexOf(`CREATE FUNCTION ${name}(`);
  if (at < 0) return '';
  const tag = /\bAS (\$\w*\$)/.exec(BASELINE_SQL.slice(at))!;
  const body = at + tag.index + tag[0].length;
  return BASELINE_SQL.slice(at, BASELINE_SQL.indexOf(tag[1]!, body) + tag[1]!.length);
}

/** The rows the baseline inserts into one table, as its INSERT statement. */
export function baselineRows(table: string): string {
  const at = BASELINE_SQL.indexOf(`INSERT INTO ${table} VALUES`);
  return at < 0 ? '' : BASELINE_SQL.slice(at, BASELINE_SQL.indexOf(');\n', at) + 2);
}
