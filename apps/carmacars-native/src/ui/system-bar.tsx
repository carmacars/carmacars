import type { ReactNode } from 'react';

// REQ-1323: the iPhone's own bar is ui/system-bar.ios.tsx. Android and the web preview have ui/bar.tsx, drawn from the same
// buttons: here a screen is only itself.
export const SYSTEM_BAR: boolean = false;
export const TabFrame = ({ children }: { title: string; logo?: boolean; children: ReactNode }) => <>{children}</>;
export const PushedFrame = ({ children }: { children: ReactNode }) => <>{children}</>;
export const SYSTEM_HEADER = {} as const;
