'use client';
import { Component, type ReactNode } from 'react';
import { reportClientError } from '@/lib/client-error/report';

/** An extra of the page frame (chat button, motion, pull to refresh). When it fails it goes away and is reported, and the page stays (REQ-1343). */
export class Extra extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override componentDidCatch(e: unknown) { reportClientError(e); }
  override render() { return this.state.failed ? null : this.props.children; }
}
