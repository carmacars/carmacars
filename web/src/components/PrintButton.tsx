'use client';

/** The one print button (REQ-1234): opens the browser's print dialog, which also saves a PDF. */
export function PrintButton({ label, testId, size = 'sm' }: { label: string; testId?: string; size?: 'sm' | 'md' }) {
  return <button type="button" className={`btn btn--primary${size === 'sm' ? ' btn--sm' : ''}`} onClick={() => window.print()} data-testid={testId}>{label}</button>;
}
