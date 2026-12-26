import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp } from '@/app-state';
import { when } from '@/logic/format';
import { color, font, space, type } from '@/theme';
import { Appear, Badge, Button, Card, Check, Notice, P, Row, Screen, Small } from '@/ui/kit';
import { COMMON, forgetSigned, GOV_SIGN, Kicker, LoadFailed, Loading, PackageSign, useOwnerApi, useOwnerLoad, type SignBox } from '@/ui/owner-docs';

// Sign your government forms (the site's /owner/sign/forms/[vehicle]): each form the car needs, filled from the records;
// the owner checks each one, then signs them all with one signature. The signature is kept beside each form, never on it.
interface Form { fill: string; form_code: string; name: string; official: boolean; state: string; signable: boolean; signed_at: string | null; badge: { text: string; tone: string } | null; needed: boolean; /** an older site does not send it */ missing?: string[];
  data_sheet: Array<{ label: string; value: string | null }> }
interface Data { vehicle_name: string; plate: string | null; due: boolean; summary: string; forms: Form[]; specs: Array<{ fill: string; sha: string; title: string }>; sign: SignBox | null }

export default function SignGovForms() {
  const { vehicle } = useLocalSearchParams<{ vehicle: string }>();
  const { open } = useApp();
  const call = useOwnerApi();
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const q = useOwnerLoad<Data>(`owner.govForms:${vehicle}`, 'owner.govForms', { vehicle: String(vehicle) });
  if (q.loading) return <Loading label="Loading your government forms" />;
  if (!q.data) return <LoadFailed error={q.error} code={q.code} onRetry={q.reload} />;
  const d = q.data;
  const todo = d.forms.filter((f) => f.needed);
  const all = todo.length > 0 && todo.every((f) => checked[f.fill]);
  return (
    <Screen grouped onRefresh={q.reload} refreshing={q.refreshing} testID="gov-form-sign">
      <Stack.Screen options={{ title: GOV_SIGN.pageTitle }} />
      <Pressable accessibilityRole="link" onPress={() => open('/owner/documents#ow-forms')}><Kicker>{COMMON.documents}</Kicker></Pressable>
      <Small>{d.vehicle_name}{d.plate ? `, ${d.plate}` : ''}</Small>
      <P style={{ marginTop: space.sm }}>{d.summary || GOV_SIGN.lead}</P>
      {!d.due || d.forms.length === 0 ? <Card testID="gov-form-sign-none"><Text style={type.body}>{GOV_SIGN.none}</Text></Card> : (<>
        {d.forms.map((f, i) => (
          <Appear key={f.fill} delay={Math.min(i, 6) * 40}>
            <Card testID="gov-form-sign-card">
              <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}><Text style={[type.h3, { flex: 1 }]}>{f.name}</Text>
                {f.badge ? <Badge label={f.badge.text} tone={f.badge.tone === 'todo' || f.badge.tone === 'warn' ? 'red' : 'muted'} /> : null}</Row>
              {f.state === 'signed' && f.signed_at ? <Small>{GOV_SIGN.signedOn(when(f.signed_at))}</Small> : null}
              {f.state === 'changed' ? <Small>{GOV_SIGN.changed}</Small> : null}
              {!f.signable && f.state !== 'ink' ? <Small>{GOV_SIGN.notSignable(f.missing ?? [])}</Small> : null}
              {f.state === 'ink' ? <Small>{GOV_SIGN.ink}</Small> : null}
              <Button label={shown[f.fill] ? GOV_SIGN.hide : GOV_SIGN.show} variant="ghost" onPress={() => setShown((x) => ({ ...x, [f.fill]: !x[f.fill] }))} testID="gov-form-show" />
              {shown[f.fill] ? (
                <Appear>
                  {f.official ? <Button label={GOV_SIGN.show} variant="outline" onPress={() => open(`/owner/documents/forms/${f.fill}/official`)} /> : null}
                  {f.data_sheet.map((r) => (
                    <View key={r.label} style={{ paddingVertical: 4, borderTopWidth: 1, borderTopColor: color.line }}>
                      <Text style={type.label}>{r.label}</Text>
                      <Text style={[type.small, { color: r.value ? color.ink : color.muted }]}>{r.value ?? GOV_SIGN.toFill}</Text>
                    </View>
                  ))}
                </Appear>
              ) : null}
              {f.needed ? <Check label={GOV_SIGN.checked(f.form_code)} on={!!checked[f.fill]} onChange={(v) => setChecked((x) => ({ ...x, [f.fill]: v }))} testID="gov-form-checked" /> : null}
            </Card>
          </Appear>
        ))}
        {d.forms.some((f) => !f.signable && f.missing?.includes('Plate')) ? <Button label={GOV_SIGN.addPlate} onPress={() => open(`/owner/vehicles/${vehicle}#plate`)} testID="gov-form-plate" /> : null}
        {todo.length === 0 ? (d.forms.every((f) => f.state === 'signed' || f.state === 'ink') ? <Notice tone="ok">{GOV_SIGN.allSigned}</Notice> : <Small>{GOV_SIGN.noneYet}</Small>) : null}
        {todo.length > 0 && !all ? <Small style={{ fontFamily: font.text }}>{GOV_SIGN.checkFirst}</Small> : null}
        {all && d.sign ? (
          <Appear>
            <Card testID="gov-form-sign-box">
              <Text style={[type.h3, { marginBottom: space.sm }]}>{GOV_SIGN.boxTitle(todo.length)}</Text>
              <PackageSign box={d.sign} onSign={(input) => call('owner.signGovForms', { params: { vehicle: String(vehicle) }, body: { forms: d.specs, input } })} onSigned={forgetSigned} testID="gov-form-sign-form" />
            </Card>
          </Appear>
        ) : null}
      </>)}
    </Screen>
  );
}
