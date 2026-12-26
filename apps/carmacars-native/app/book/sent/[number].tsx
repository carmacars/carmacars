import { Linking, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { REQUEST_NEXT, REQUEST_NEXT_INSURER, SENT } from '@/logic/book/web';
import { clock, longDate } from '@/logic/book/dates';
import { color, font, radius, space, type, TITLE } from '@/theme';
import { Appear, Busy, Button, Failed, Notice, Screen } from '@/ui/kit';
import { BookNowButton, BookNowSteps } from '@/ui/renter/book-now';
import { BOOK_NOW, bookNowWords, type BookingView } from '@/logic/renter/shared';
import { RequestNotice, SentMoment } from '@/ui/book/parts';
import { lastFor } from '@/ui/book/last';

// The request received page (/book/sent/[number]) in the website's words (sent-copy.ts, request-copy.ts): the number
// plate, the lead, the optional licence upload (REQ-697), what happens next, what was asked for and how to change it.
// A request on an example car (EQ-) is an enquiry, with its own steps.
export default function Sent() {
  const { number: raw } = useLocalSearchParams<{ number: string }>();
  const number = decodeURIComponent(raw ?? '');
  const { api, session } = useApp();
  const router = useRouter();
  const page = useLoad(`book.sent:${number}`, () => api.call('book.sent', { params: { number } }));
  // REQ-1420: what is left before this request becomes an offer by itself (a renter who is signed in)
  const v = useLoad<BookingView>(session ? `renter.booking:${number}` : null, () => api.call('renter.booking', { params: { number } }));
  const w = bookNowWords(v.data?.book_now);
  if ((page.loading && !page.data) || (v.loading && !v.data)) return <Busy label="Loading" />;
  if (!page.data) return <Failed message={page.error ?? 'This page could not be loaded.'} onRetry={page.reload} />;
  const d = page.data;
  const T = d.tokens;
  const r = lastFor(number);
  const first = r?.first ?? '';
  const email = r?.email ? <Text> to <Text style={s.b}>{r.email}</Text></Text> : null;
  const contact = (what: 'request' | 'enquiry', after = '') => (
    <Text style={type.small}>
      {d.bookings ? <>Email <Text style={s.link} onPress={() => void Linking.openURL(`mailto:${d.bookings}`)}>{d.bookings}</Text>{SENT.emailWith(what)}</> : null}
      {d.phone ? <>{SENT.orCall}<Text style={s.link} onPress={() => void Linking.openURL(`tel:${d.phone}`)}>{d.phoneDisplay}</Text></> : null}.{after}
    </Text>
  );
  const Step = ({ h, children, who }: { h: string; children: React.ReactNode; who: string }) => (
    <View style={s.step}><Text style={type.h3}>{h}</Text><Text style={type.body}>{children}</Text><Text style={s.who}>{who}</Text></View>
  );
  const head = (title: string, label: string, lead: React.ReactNode, testID: string) => (
    <View style={s.head}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
        <Text style={s.plate} testID="request-number">{number}</Text><Text style={[type.small, { color: color.quiet }]}>{label}</Text>
      </View>
      <Text accessibilityRole="header" style={[type.d1, { color: color.white, marginTop: space.md }]} testID={testID}>{title}</Text>
      {lead}
    </View>
  );

  if (d.enquiry) {
    return (
      <View style={{ flex: 1 }}>
        <Screen padded={false} testID="enquiry-sent">
          <Stack.Screen options={{ title: 'Enquiry sent' }} />
          {head(SENT.enquiryTitle(first), SENT.enquiryNumber, <Text style={[type.lead, { color: color.quiet, marginTop: space.sm }]} testID={d.hasMatch ? 'enquiry-match' : undefined}>{d.hasMatch ? SENT.enquiryMatch : SENT.enquiryLead(T)}</Text>, 'enquiry-title')}
          <View style={s.body}>
            <Text accessibilityRole="header" style={TITLE}>{SENT.next}</Text>
            {SENT.enquirySteps(T, d.hasMatch).map(([h, p, who], i) => <Appear key={h} delay={i * 60}><Step h={h} who={who}>{i === 1 ? <>{SENT.byEmail.trim()}{email}{p}</> : p}</Step></Appear>)}
            <Text accessibilityRole="header" style={[type.h2, { marginTop: space.lg }]}>{SENT.questions}</Text>
            {contact('enquiry')}
            <Button label={SENT.back} variant="outline" onPress={() => router.replace('/cars' as never)} style={{ marginTop: space.md }} />
          </View>
        </Screen>
        <SentMoment />
      </View>
    );
  }

  const rows: Array<[string, string]> = r ? [
    [SENT.rows.car, r.car], [SENT.rows.pickup, `${longDate(r.from)}, ${clock(r.tf)}${r.deliver ? SENT.rows.delivered : ''}`], [SENT.rows.ret, `${longDate(r.to)}, ${clock(r.tt)}`],
    ...(r.days ? [[SENT.rows.length, `${r.days} ${r.days === 1 ? 'day' : 'days'}`] as [string, string]] : []),
    ...(r.total !== null ? [[SENT.rows.total, `${r.total}${SENT.rows.totalNote}`] as [string, string]] : []),
    ...(r.deposit !== null ? [[SENT.rows.deposit(T.depWhen), r.deposit] as [string, string]] : [])
  ] : [];
  return (
    <View style={{ flex: 1 }}>
      <Screen padded={false} testID="request-sent">
        <Stack.Screen options={{ title: 'Request sent' }} />
        {head(SENT.title(first), SENT.requestNumber, <Text style={[type.lead, { color: color.quiet, marginTop: space.sm }]}>{SENT.lead(T)}</Text>, 'request-sent-title')}
        <View style={s.body}>
          {r?.instantNo ? <Notice title={SENT.instantNo}>{SENT.instantNoBody}</Notice> : null}
          <Appear>
            {v.data && v.data.status !== 'requested' ? (
              <View style={s.licence} testID="sent-moved-on">
                <Text accessibilityRole="header" style={type.h1}>{v.data.status === 'offered' ? BOOK_NOW.readyTitle : BOOK_NOW.booked}</Text>
                <Text style={type.body}>{v.data.status === 'offered' ? BOOK_NOW.readyText : BOOK_NOW.bookedText}</Text>
                <Button label={v.data.status === 'offered' ? BOOK_NOW.see : BOOK_NOW.open} onPress={() => router.push(`/trip/${encodeURIComponent(number)}${v.data!.status === 'offered' ? '/offer' : ''}` as never)} />
              </View>
            ) : w && v.data ? (
              <View style={s.licence} testID="sent-book-now">
                <Text style={[type.small, { color: color.red, fontFamily: font.semi }]}>{BOOK_NOW.kicker}</Text>
                <Text accessibilityRole="header" style={type.h1}>{w.cta ? BOOK_NOW.title : w.title}</Text>
                <Text style={type.body}>{w.text}</Text>
                <BookNowSteps path={v.data.book_now!} />
                <BookNowButton number={number} path={v.data.book_now!} />
                <Text style={type.small}>{BOOK_NOW.depends} {BOOK_NOW.skipNote}</Text>
              </View>
            ) : (
              <View style={s.licence} testID="sent-licence">
                <Text accessibilityRole="header" style={type.h2}>{v.data ? BOOK_NOW.no : SENT.licence}</Text>
                <Text style={type.body}>{v.data ? BOOK_NOW.noText : SENT.licenceBody}</Text>
                <Button label={SENT.licenceButton} onPress={() => router.push(`/trip/${encodeURIComponent(number)}/verify` as never)} testID="sent-licence-link" />
                {session ? null : <Text style={type.small}>{SENT.licenceNote}</Text>}
              </View>
            )}
          </Appear>
          <RequestNotice insurer={r?.coverage === '5'} />
          <Text accessibilityRole="header" style={[type.h1, { marginTop: space.lg }]}>{SENT.next}</Text>
          {r?.coverage === '5' ? REQUEST_NEXT_INSURER.map(([h, t], i) => (
            <Appear key={h} delay={i * 60}><Step h={h} who={T.brand}>{t}{i === 0 ? SENT.replyLine(T) : <>{SENT.byEmail}{email}.</>}</Step></Appear>)) : REQUEST_NEXT.map(([h, t], i) => (
            <Appear key={i} delay={i * 60}>
              <Step h={h} who={i === 2 ? SENT.you : T.brand}>{t}{i === 0 ? SENT.replyLine(T) : null}{i === 1 ? <>{SENT.byEmail}{email}. {SENT.offerLine(T)}</> : null}{i === 2 ? SENT.takenLine : null}</Step>
            </Appear>))}
          {r?.coverage === '5' ? null : <Step h={SENT.coverage} who={SENT.you}>{SENT.coverageBody(T)}{r ? SENT.coverageOption[r.coverage] ?? '' : ''}</Step>}
          <Step h={SENT.pickupDay} who={SENT.both}>{SENT.pickupDayBody(T)}</Step>

          {r ? (
            <View style={{ marginTop: space.lg }}>
              <Text accessibilityRole="header" style={type.h2}>{SENT.asked}</Text>
              {rows.map(([k, v]) => <View key={k} style={s.row}><Text style={[type.body, { flex: 1, color: color.muted }]}>{k}</Text><Text style={[type.body, { flex: 1.4, color: color.ink }]}>{v}</Text></View>)}
            </View>
          ) : <Notice title={SENT.withUs}>{SENT.withUsBody}</Notice>}
          <Text accessibilityRole="header" style={[type.h2, { marginTop: space.lg }]}>{SENT.change}</Text>
          {contact('request')}
          <View style={{ gap: space.sm, marginTop: space.md }}>
            <Button label={SENT.back} variant="outline" onPress={() => router.replace('/cars' as never)} />
            <Button label={SENT.how} variant="outline" onPress={() => router.push('/info/how-it-works' as never)} />
          </View>
        </View>
      </Screen>
      <SentMoment />
    </View>
  );
}

const s = StyleSheet.create({
  head: { backgroundColor: color.black, padding: space.lg, paddingTop: space.xl },
  plate: { fontFamily: font.semi, fontSize: 20, color: color.ink, backgroundColor: color.white, paddingHorizontal: space.sm, paddingVertical: 4, borderRadius: radius.sm, letterSpacing: 1 },
  body: { padding: space.lg, gap: space.md },
  b: { fontFamily: font.semi, color: color.ink },
  link: { color: color.red, fontFamily: font.semi },
  licence: { borderWidth: 2, borderColor: color.red, borderRadius: radius.md, padding: space.lg, gap: space.sm },
  step: { borderLeftWidth: 3, borderLeftColor: color.red, paddingLeft: space.md, paddingVertical: space.xs, gap: 2 },
  who: { ...type.small, color: color.muted, fontFamily: font.semi },
  row: { flexDirection: 'row', gap: space.md, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line }
});
