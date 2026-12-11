// A step of a progress tracker (Milestones.tsx). No imports, so the app shares it (REQ-844).
export type MilestoneState = 'done' | 'now' | 'later';
export interface Milestone { key: string; label: string; state: MilestoneState; hint?: string | null; when?: string | null; href?: string | null; cta?: string | null;
  /** now: the person acts on it (else the team does) */ yours?: boolean;
  /** done because it does not apply (drawn dashed, no check) */ skipped?: boolean;
  /** now: whose turn, in the viewer's words (else Your turn / Our turn) */ turn?: string }
