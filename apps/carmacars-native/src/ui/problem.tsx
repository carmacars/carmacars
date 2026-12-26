import { Component, useEffect, type ReactNode } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { router, type ErrorBoundaryProps } from 'expo-router';
import { API_URL, APP_VERSION, PLATFORM, REAL_PHONE } from '@/native';
import { errorReport } from '@/logic/report-error';
import { color, space, type } from '@/theme';
import { Button } from '@/ui/kit';

// REQ-1281: nothing in the app caught an error, so on a phone any error in any screen, tap or timer closed the whole app.
// Now an error in one part of a page leaves the rest of the page, an error in a page shows Try again, an error in a tap or
// a timer leaves the screen as it was, and each is sent to the site's error list.
const sent = new Set<string>();
let here = '/';
/** The screen in front, for the reports (app/_layout.tsx keeps it). */
export const setHere = (path: string) => { here = path; };
export const hereNow = () => here;
/** What went wrong since the last question of the Simulator's walk (ui/tour.ts): a page that shows Try again is a failed check. */
export const wrong: string[] = [];
/** What the keyboard said, for the same walk: its picture alone does not tell why a box lies under it. */
export const notes: string[] = [];
export function report(e: unknown, part?: string): void {
  if (!REAL_PHONE) wrong.push(`${part ?? 'a tap or a timer'}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300));
  const body = errorReport(e, { path: here, version: APP_VERSION, platform: PLATFORM, part }, sent);
  if (body && !__DEV__ && REAL_PHONE) void fetch(`${API_URL}/api/client-error`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => undefined);
}

/** Errors outside a draw (a tap, a timer, an effect's callback): React Native closes the app on them unless this is set. */
export function catchAll(): void {
  const g = globalThis as { ErrorUtils?: { setGlobalHandler(f: (e: unknown, fatal?: boolean) => void): void } };
  if (__DEV__ || !g.ErrorUtils) return;
  g.ErrorUtils.setGlobalHandler((e) => report(e));
}

/** A page that failed to draw: what happened, Try again, and the way home. */
export function PageProblem({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => { report(error, 'page'); }, [error]);
  return (
    <ScrollView style={{ backgroundColor: color.white }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: space.xl, gap: space.md }} testID="page-problem">
      <Text accessibilityRole="header" style={type.h2}>This page did not open</Text>
      <Text style={type.body}>Something went wrong and we have been told. Try again, or go back to your home page.</Text>
      {REAL_PHONE ? null : <Text style={type.small} testID="problem-why">{`${error.message}\n${(error.stack ?? '').slice(0, 900)}`}</Text>}
      <Button label="Try again" onPress={() => void retry()} testID="problem-retry" />
      <Button label="Go to my home" variant="outline" onPress={() => { router.replace('/' as never); void retry(); }} testID="problem-home" />
    </ScrollView>
  );
}

/** One part of a page: when it fails to draw, a short line stands in its place and the rest of the page stays. */
export class Part extends Component<{ id: string; inline?: boolean; children: ReactNode }, { bad: boolean }> {
  state = { bad: false };
  static getDerivedStateFromError() { return { bad: true }; }
  componentDidCatch(e: unknown) { report(e, this.props.id); }
  render() {
    if (!this.state.bad) return this.props.children;
    if (this.props.inline) return null;
    return <View style={{ paddingVertical: space.sm }} testID="part-problem"><Text style={[type.small, { color: color.muted }]}>This part could not be shown. Pull down to try again.</Text></View>;
  }
}
