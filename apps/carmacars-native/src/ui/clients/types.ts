import type { ReactNode } from 'react';

// REQ-842: what a native counterpart of a website client component gets from the screen renderer (slice 3,
// src/ui/screen/render.tsx): the props the website's server component passed it (serialisable values only), its
// children already drawn, and the screen it sits on.
export interface ClientCtx { open: (href: string) => void; reload: () => void; path: string }
export interface ClientProps<P = Record<string, unknown>> { p: P; kids?: ReactNode; ctx: ClientCtx }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ClientComp<P = any> = (props: ClientProps<P>) => ReactNode;
