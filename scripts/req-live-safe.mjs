// REQ-1296: the repository and its workflow logs are public, and an SQL error's text can hold a value from the database (a
// cast of a name to a number prints the name). So a database check says only true, false, null or an error code there.
export function safeSqlDetail(detail) {
  if (detail == null) return null
  const d = String(detail)
  if (/^(returned (false|null)|error [0-9A-Z]{5}|skipped \(no --sql\))$/.test(d)) return d
  return 'error (its text is hidden: this log is public)'
}
