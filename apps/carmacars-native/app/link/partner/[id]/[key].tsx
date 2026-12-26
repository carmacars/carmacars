import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { openSite } from '@/native';
import { dollars, invoiceMeta, PORTAL_WORDS as W, portalDetail, portalFacts, portalHeadline, type AccPartner } from '@/logic/account/shared';
import type { PrefChange, PrefState } from '@/shared';
import { color, font, radius, space, type, TITLE } from '@/theme';
import { Appear, Busy, Failed, Screen, Small } from '@/ui/kit';
import { CopyButton, Say } from '@/ui/account/parts';
import { NotificationPrefs } from '@/ui/clients/settings/NotificationPrefs';
import { NowBand, PartnerBankForm, PartnerContactForm, RpChip, RpRow } from '@/ui/account/partner';

// A referral partner's own page (web app/partners/portal/[id]/[key]/page.tsx, migration 0164): the link only they hold, no
// sign-in. The totals in the dark band, the link and code with Copy, the invoices CarmaCars sent them, their referrals as
// cards, where we pay them and what we send them. The server checks the id and key as the web page does.
export default function PartnerPortal() {
  const { id, key } = useLocalSearchParams<{ id: string; key: string }>();
  const { api, open } = useApp();
  const r = useLoad<AccPartner>(`link:partner:${id}`, () => api.call('link.partner', { params: { id, key } }));
  if (r.loading) return <Screen><Busy label="Opening your page" shape="cards" /></Screen>;
  if (!r.data) return <Screen><Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /></Screen>;
  const d = r.data;
  const t = d.totals;
  const saveNotify = (change: PrefChange) => api.call('link.partnerNotify', { params: { id, key }, body: change as never });
  return (
    <Screen testID="partner-portal" onRefresh={r.reload} refreshing={r.refreshing}>
      <Stack.Screen options={{ title: W.title }} />
      <View style={{ gap: space.xl }}>
        <Appear><View style={{ gap: space.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <View style={{ width: 4, height: 16, borderRadius: radius.badge, backgroundColor: color.red }} />
            <Text style={[type.label, { fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase', color: color.muted, flexShrink: 1 }]}>{W.kicker(d.partner.kind)}</Text>
          </View>
          <Text accessibilityRole="header" style={TITLE}>{d.partner.business_name}</Text>
          <Text style={[type.body, { color: color.muted }]}>{W.rate(d.partner.rate_text)}</Text>
          {d.partner.status !== 'active' ? <Say tone="warn">{W.notActive(d.partner.status)}</Say> : null}
        </View></Appear>

        <NowBand testID="portal-totals" kicker={W.earnings} headline={portalHeadline(t)} detail={portalDetail(t)} facts={portalFacts(t)} />

        <Appear delay={60}><View style={{ gap: space.md, padding: space.lg, borderWidth: 1, borderColor: color.line, borderRadius: radius.lg, backgroundColor: color.white }}>
          <Text accessibilityRole="header" style={type.h3}>{W.linkTitle}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.lg, rowGap: space.sm }}>
            <Text style={type.body}>Code <Text style={{ fontFamily: font.display, fontSize: 18, color: color.ink }} selectable testID="portal-code">{d.partner.referral_code}</Text></Text>
            <CopyButton text={d.partner.referral_code} label={W.copyCode} done={W.copied} outline />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.lg, rowGap: space.sm }}>
            <Text style={[type.small, { color: color.body, flexShrink: 1 }]}>Link <Text style={{ fontFamily: font.display, fontSize: 18, color: color.ink }} selectable testID="portal-link">{d.link.replace(/^https?:\/\//, '')}</Text></Text>
            <CopyButton text={d.link} label={W.copyLink} done={W.copied} outline />
          </View>
          <Small>{W.linkNote}</Small>
        </View></Appear>

        {d.invoices.length > 0 ? (
          <Appear delay={90}><View style={{ gap: space.sm }} testID="portal-invoices">
            <Text accessibilityRole="header" style={type.h2}>{W.invoicesTitle}</Text>
            {d.invoices.map((v) => (
              <RpRow key={v.invoice_number} title={v.invoice_number} amount={`${dollars(v.balance_cents)} due`} onPress={() => void openSite(`/api/partner-invoice/${v.view_token}`, d.site)}
                meta={<><Text style={type.small}>{invoiceMeta(v)}</Text><RpChip status={v.state} label={v.state.replace('_', ' ')} /></>} />))}
            <Small>{W.invoicesNote}</Small>
          </View></Appear>) : null}

        <Appear delay={120}><View style={{ gap: space.sm }}>
          <Text accessibilityRole="header" style={type.h2}>{W.rowsTitle}</Text>
          {d.rows.length === 0 ? (
            <View style={{ borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: color.quiet, padding: space.lg }}><Text style={[type.body, { color: color.muted }]}>{W.empty}</Text></View>
          ) : (
            <View style={{ gap: space.sm }} testID="portal-rows">
              {d.rows.map((x, i) => (
                <RpRow key={i} title={x.first_name || 'Customer'} amount={dollars(x.amount_cents)}
                  meta={<><Text style={type.small}>{x.month} · </Text><RpChip status={x.status} label={`${x.status}${x.paid_on ? ` ${x.paid_on}` : ''}`} /></>} />))}
            </View>)}
          <Small>{W.rowsNote}</Small>
        </View></Appear>

        <PartnerBankForm id={id} k={key} view={d.bank} />
        {d.contact ? <PartnerContactForm id={id} k={key} view={d.contact} /> : null}

        {d.notify ? (
          <Appear delay={150}><View style={{ gap: space.sm }} testID="portal-notifications">
            <Text accessibilityRole="header" style={type.h2}>{W.notifyTitle}</Text>
            <NotificationPrefs p={{ idp: 'np-partner', initial: d.notify as PrefState, save: saveNotify as never }} ctx={{ open, reload: r.reload, path: `/partners/portal/${id}/${key}` }} />
          </View></Appear>) : null}
      </View>
    </Screen>
  );
}
