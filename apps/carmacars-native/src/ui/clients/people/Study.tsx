// Mirrors features/academy/Study.tsx: a section's lessons, then its quiz (graded in the database).
// The quiz's integrity watch is the website's own (academy/integrity.ts): the app leaving the screen (in the background or
// covered, AppState) counts as the page hidden or blurred, and each first pick's time is kept; the report goes with the answers.
import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, Text, View } from 'react-native';
import { IntegrityWatch } from '../../../../../../web/src/features/academy/integrity.ts';
import { Appear, Button, Card, H3, Notice, Row, Small, Badge } from '@/ui/kit';
import { color, radius, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { useAct } from '../act';
import { LessonPlayer } from './LessonVideo';
import { HONEST_NOTE, ownJokeQuip, pct, waitLeft, type QuizFix, type QuizFixResult, type QuizResult, type QuizStart, type QuizVoided, type QuizWait, type SectionView } from './rules';

export const Study: ClientComp<{ s: SectionView; base: string }> = ({ p: { s, base }, ctx }) => {
  const act = useAct();
  const [viewed, setViewed] = useState<Record<string, boolean>>(Object.fromEntries(s.lessons.map((l) => [l.id, !!l.viewed])));
  const [wait, setWait] = useState<QuizWait | undefined>(s.quiz);
  const seen = (id: string) => { if (viewed[id]) return; setViewed((v) => ({ ...v, [id]: true })); void act('ops', 'academy_viewed', { lesson: id }); };
  useEffect(() => {
    if (s.opened_at) return;
    void act<{ quiz: QuizWait }>('ops', 'academy_opened', { section: s.id }).then((r) => { if (r.ok) setWait(r.data.quiz); });
  }, [s.id, s.opened_at]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View>
      {s.lessons.map((l, i) => (
        <Appear key={l.id} delay={i * 60}>
          <Card testID={`lesson-${i}`}>
            <Row style={{ flexWrap: 'wrap' }}><H3>{i + 1}. {l.title}</H3>{viewed[l.id] ? <Badge label="Watched" tone="ok" /> : null}</Row>
            <LessonPlayer lesson={l} onDone={() => seen(l.id)} testId={`lesson-video-${i}`} admin={base.startsWith('/admin')} />
          </Card>
        </Appear>
      ))}
      <Quiz s={s} base={base} wait={wait} setWait={setWait} onPassed={ctx.reload} open={ctx.open} />
    </View>
  );
};

function Quiz({ s, base, wait, setWait, onPassed, open }: { s: SectionView; base: string; wait: QuizWait | undefined; setWait: (w: QuizWait | undefined) => void; onPassed: () => void; open: (h: string) => void }) {
  const act = useAct();
  const [quiz, setQuiz] = useState<QuizStart | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [res, setRes] = useState<QuizResult | null>(null);
  const [fix, setFix] = useState<QuizFix | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [voided, setVoided] = useState('');
  const watch = useRef<IntegrityWatch | null>(null);
  const left = wait && !wait.ok ? waitLeft(wait.until, now) : '';
  useEffect(() => {
    if (!wait || wait.ok) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [wait]);
  const ready = !wait || wait.ok || !left;
  const start = async () => {
    setBusy(true); setErr('');
    const r = await act<QuizStart>('ops', 'academy_quiz_start', { section: s.id });
    setBusy(false);
    if (!r.ok) { setErr(r.message); return; }
    setQuiz(r.data); setRes(null); setVoided('');
    setFix(r.data.fix ?? null); setAnswers(r.data.fix?.given ?? {});
    // a fix of the same quiz keeps counting from the first try; no browser driver can run the app (no webdriver, markers or devtools)
    if (!r.data.fix || !watch.current) watch.current = new IntegrityWatch({ webdriver: false, markers: [], cdp: false }, Date.now());
  };
  // the app left the screen while the quiz is open (the website: the page lost focus or was hidden)
  useEffect(() => {
    if (!quiz || res) return;
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') watch.current?.back(); else watch.current?.leave(); });
    return () => sub.remove();
  }, [quiz, res]);
  const qs = quiz?.questions ?? [];
  const all = qs.length > 0 && qs.every((q) => answers[q.id] !== undefined);
  const submit = async () => {
    if (!all) { setErr('Answer every question first.'); return; }
    setBusy(true); setErr('');
    const r = await act<QuizResult | QuizFixResult | QuizVoided>('ops', 'academy_quiz_submit', { section: s.id, answers, integrity: watch.current?.report() ?? null });
    setBusy(false);
    if (!r.ok) { setErr(r.message); return; }
    if ('voided' in r.data) { watch.current = null; setFix(null); setQuiz(null); setAnswers({}); setWait(r.data.quiz); setNow(Date.now()); setVoided(r.data.message ?? 'This attempt was voided.'); return; }
    if ('fix' in r.data && r.data.fix) { setFix({ wrong: r.data.wrong, given: answers }); return; }
    const g = r.data as QuizResult;
    watch.current = null;
    setFix(null); setRes(g); setWait(g.quiz); setNow(Date.now());
    if (g.passed) onPassed();
  };
  const by = new Map(res?.results.map((x) => [x.id, x]) ?? []);
  const toFix = new Set(fix?.wrong ?? []);
  const count = s.question_count ?? s.questions.length;
  return (
    <Card testID="quiz">
      <H3>Quiz: {s.title}</H3>
      <Small>{count} questions. Pass mark {pct(s.pass_bps)}.{s.passed ? ` Passed (best ${pct(s.best_bps)}).` : ''}{typeof quiz?.tries_left === 'number' ? ` ${quiz.tries_left} ${quiz.tries_left === 1 ? 'try' : 'tries'} left today.` : ''}</Small>
      {!quiz && (ready
        ? <Button label={busy ? 'Starting' : 'Start the quiz'} onPress={() => void start()} busy={busy} testID="quiz-start" />
        : <View testID="quiz-wait"><Notice tone="warn">{`${wait?.message ?? ''}${left ? ` Opens in ${left}.` : ''}`}</Notice></View>)}
      {quiz && fix && !res ? <View testID="quiz-fix"><Notice tone="warn" title="Fix the ones marked wrong">{`${fix.wrong.length} of ${qs.length} ${fix.wrong.length === 1 ? 'answer is' : 'answers are'} wrong. You can change only those, once. The next check counts.`}</Notice></View> : null}
      <Small style={{ marginVertical: space.sm }} >{HONEST_NOTE}</Small>
      {voided ? <View testID="quiz-voided"><Notice tone="warn" title="Attempt voided">{voided}</Notice></View> : null}
      {quiz ? qs.map((q, qi) => {
        const r = by.get(q.id);
        const locked = !!res || (!!fix && !toFix.has(q.id));
        const shown = r && r.given !== null ? q.keys.indexOf(r.given) : -1;
        const quip = r && shown >= 0 && q.joke === shown ? ownJokeQuip(q.options[shown]) : '';
        return (
          <View key={q.id} testID={`q-${qi}`} style={{ marginBottom: space.lg }}>
            <Text style={[type.h3, { marginBottom: space.xs }]}>{qi + 1}. {q.prompt}</Text>
            {!res && fix ? (toFix.has(q.id) ? <Small>Marked wrong: choose again.</Small> : <Small>Right. Kept as you answered.</Small>) : null}
            {q.options.map((o, oi) => {
              const k = q.keys[oi] ?? oi;
              const on = answers[q.id] === k;
              const right = !!r && r.answer !== null && k === r.answer;
              const wrong = !!r && k === r.given && !r.right;
              return (
                <Pressable key={oi} testID={`q-${qi}-${oi}`} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: locked }} disabled={locked} onPress={() => { watch.current?.pick(q.id, Date.now()); setAnswers((a) => ({ ...a, [q.id]: k })); }}
                  style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm, marginTop: space.xs, borderWidth: 1.5, borderRadius: radius.md,
                    borderColor: right ? color.ok : wrong ? color.red : on ? color.ink : color.line, backgroundColor: right ? color.okSoft : wrong ? color.redSoft : color.white }}>
                  <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: on ? color.red : color.quiet, alignItems: 'center', justifyContent: 'center' }}>{on ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color.red }} /> : null}</View>
                  <Text style={[type.body, { flex: 1 }]}>{o}{right ? ' (right answer)' : ''}</Text>
                </Pressable>
              );
            })}
            {r ? <Small style={{ color: r.right ? color.ok : color.red, marginTop: space.xs }}>{r.right ? 'Right.' : 'Not quite.'}{quip ? ` ${quip}` : ''} {r.explain}</Small> : null}
          </View>
        );
      }) : null}
      {quiz && !res ? <Button label={busy ? 'Checking' : fix ? 'Check my fixes' : 'Check my answers'} onPress={() => void submit()} busy={busy} testID="quiz-submit" /> : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {res ? (
        <View testID="quiz-result" style={{ marginTop: space.md }}>
          <Notice tone={res.passed ? 'ok' : 'warn'} title={`${res.passed ? 'Passed' : 'Not passed yet'}: ${res.correct} of ${res.total} (${pct(res.score_bps)})`}>
            {res.passed ? (s.next ? 'The next section is open.' : 'You finished this path.') : `You need ${pct(res.pass_bps)}. Go over the lessons again. ${res.quiz?.message ?? ''}`}
          </Notice>
          <Row style={{ flexWrap: 'wrap', marginTop: space.sm }}>
            {!res.passed ? <Button label={ready ? 'Try again' : `Try again in ${left}`} disabled={busy || !ready} testID="quiz-retry" onPress={() => { setRes(null); setFix(null); setQuiz(null); setAnswers({}); void start(); }} /> : null}
            {res.passed && s.next ? <Button label="Next section" testID="quiz-next" onPress={() => open(`${base}/${s.path}/${s.next}`)} /> : null}
            <Button label="Back to my paths" variant="ghost" onPress={() => open(base)} />
          </Row>
          {!res.passed ? <Small>{ready ? 'Go over the lessons first.' : 'Wait for the minute to pass, then press Try again.'}</Small> : null}
        </View>
      ) : null}
    </Card>
  );
}
