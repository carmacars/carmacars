import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type TextInputProps, type TextStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp, useAct } from '@/app-state';
import { AUTH, CHANNEL_HINT, CHANNEL_LABEL, CHANNELS, type Channel } from '@/logic/auth/shared-auth';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Appear, Button, Field, Notice } from '@/ui/kit';
import { BOT_CHECK_FAILED, useBotCheck } from '@/ui/shell';
import { Icon } from '@/ui/icons';

// The parts the sign-in and account screens share (REQ-844), drawn as the website's auth pages draw them at 375 px:
// the Sign in / Create account tabs, the password field with Show, links inside a sentence, the terms box, the channel
// choice and the two forms that send a link by email.

/** A link inside a sentence (the site's .link): red, underlined, opens a screen of the app. */
export function InlineLink({ label, to, onPress, testID }: { label: string; to?: string; onPress?: () => void; testID?: string }) {
  const { open } = useApp();
  return <Text testID={testID} accessibilityRole="link" onPress={onPress ?? (() => to && open(to))} style={s.link} suppressHighlighting>{label}</Text>;
}

/** REQ-1039: a link alone on its line ("Forgot your password?", "Back to sign in"): the whole 44 pt line is its tap area. */
export function LinkLine({ label, to, onPress, testID, style }: { label: string; to?: string; onPress?: () => void; testID?: string; style?: StyleProp<TextStyle> }) {
  const { open } = useApp();
  return (
    <Pressable testID={testID} accessibilityRole="link" onPress={onPress ?? (() => to && open(to))} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
      <Text style={[style, s.link]}>{label}</Text>
    </Pressable>
  );
}

/** Sign in | Create account: the site's tabs (a red bar under the current one). */
export function AuthTabs({ current }: { current: 'in' | 'new' }) {
  const router = useRouter();
  const tab = (key: 'in' | 'new', label: string, href: string) => (
    <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: current === key }} onPress={() => { if (current !== key) router.replace(href as never); }} style={s.tab} hitSlop={6}>
      <Text style={[type.button, { color: current === key ? color.ink : color.muted }]}>{label}</Text>
      {current === key ? <Appear style={s.tabBar}><View /></Appear> : null}
    </Pressable>
  );
  return <View accessibilityRole="tablist" accessibilityLabel="Sign in or create an account" style={s.tabs}>{tab('in', AUTH.tabIn, '/sign-in')}{tab('new', AUTH.tabNew, '/auth/create-account')}</View>;
}

/** The password field with the site's Show / Hide button. */
export function PasswordField({ label, error, help, ...input }: { label: string; error?: string | null; help?: string } & TextInputProps) {
  const [show, setShow] = useState(false);
  return (
    <View>
      <Field label={label} error={error} help={help} {...input} secureTextEntry={!show} autoCapitalize="none" autoCorrect={false} style={{ paddingRight: 72 }} />
      <Pressable accessibilityRole="button" accessibilityLabel={show ? 'Hide password' : 'Show password'} accessibilityState={{ selected: show }} onPress={() => setShow((v) => !v)} style={s.show} hitSlop={8} testID="password-toggle">
        <Text style={[type.label, { color: color.ink }]}>{show ? 'Hide' : 'Show'}</Text>
      </Pressable>
    </View>
  );
}

/** "I am 21 or older and agree to the Terms of use and Privacy policy." */
export function AgreeBox({ on, onChange, minAge, error }: { on: boolean; onChange: (v: boolean) => void; minAge: string; error?: string | null }) {
  return (
    <View style={{ marginBottom: space.md }}>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={() => onChange(!on)} style={s.check} testID="agree">
        <View style={[s.box, on && { backgroundColor: color.red, borderColor: color.red }, !!error && { borderColor: color.red }]}>{on ? <Icon name="tick" size={16} tint={color.white} /> : null}</View>
        <Text style={[type.small, { flex: 1, color: color.body }]}>{AUTH.agree(minAge)} <InlineLink label={AUTH.terms} to="/terms" /> {AUTH.and} <InlineLink label={AUTH.privacy} to="/privacy" />.</Text>
      </Pressable>
      {error ? <Text accessibilityLiveRegion="polite" style={[type.small, { color: color.red }]}>{error}</Text> : null}
    </View>
  );
}

/** "How should we reach you?": Email, Text or Both, each with its line (the site's ChannelChoice). */
export function ChannelChoice({ value, onChange, hint }: { value: Channel; onChange: (c: Channel) => void; hint?: string }) {
  return (
    <View accessibilityRole="radiogroup" style={{ marginBottom: space.md, gap: space.sm }}>
      <Text style={type.label}>{AUTH.reach}</Text>
      {CHANNELS.map((c) => (
        <Pressable key={c} accessibilityRole="radio" accessibilityState={{ checked: value === c }} onPress={() => onChange(c)} style={[s.option, value === c && { borderColor: color.ink }]} testID={`signup-channel-${c}`}>
          <View style={[s.radio, value === c && { borderColor: color.red }]}>{value === c ? <View style={s.dot} /> : null}</View>
          <View style={{ flex: 1 }}>
            <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{CHANNEL_LABEL[c]}</Text>
            <Text style={type.small}>{CHANNEL_HINT[c]}</Text>
          </View>
        </Pressable>
      ))}
      {hint ? <Text style={type.small}>{hint}</Text> : null}
    </View>
  );
}

/** The success box of a form that sent an email ("Check your email"). */
export const Sent = ({ children }: { children: ReactNode }) => <Appear><Notice tone="ok" title={AUTH.checkEmail}>{children}</Notice></Appear>;

/** The password link by email (the site's ResetForm): the reset page, an expired link and a link that no longer works. */
export function ResetForm({ email: start = '', label = AUTH.sendLink }: { email?: string; label?: string }) {
  const { api } = useApp();
  const bot = useBotCheck();
  const { busy, error, fieldErrors, act, setError } = useAct();
  const [email, setEmail] = useState(start);
  const [done, setDone] = useState(false);
  const send = async () => {
    const token = await bot.ask();
    if (token === null) { setError(BOT_CHECK_FAILED); return; }
    const r = await act('send', () => api.call('auth.reset', { body: { email, turnstile: token || undefined } }));
    if (r.ok) setDone(true);
  };
  if (done) return <Sent>{AUTH.resetSent}</Sent>;
  return (
    <View testID="reset-form">
      {bot.sheet}
      {error && !Object.keys(fieldErrors).length ? <Notice tone="bad">{error}</Notice> : null}
      <Field label={AUTH.email} value={email} onChangeText={setEmail} error={fieldErrors.email} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" returnKeyType="send" onSubmitEditing={() => void send()} testID="reset-email" />
      <Button label={busy ? AUTH.sending : label} onPress={() => void send()} busy={!!busy} testID="reset-send" />
    </View>
  );
}

/** "Send a new confirmation link" (an unconfirmed sign-in, an expired confirmation link). */
export function ResendConfirm({ email: start = '', withField = true, spam = false }: { email?: string; withField?: boolean; spam?: boolean }) {
  const { api } = useApp();
  const { busy, error, act } = useAct();
  const [email, setEmail] = useState(start);
  const [done, setDone] = useState(false);
  const send = async () => { const r = await act('send', () => api.call('auth.confirmAgain', { body: { email: withField ? email : start } })); if (r.ok) setDone(true); };
  const sent = spam ? AUTH.resentConfirmSpam : AUTH.resentConfirm;
  if (done && withField) return <Sent>{sent}</Sent>;
  return (
    <View>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {withField ? <Field label={AUTH.email} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" /> : null}
      <Button label={busy ? AUTH.sending : AUTH.resendConfirm} onPress={() => void send()} busy={!!busy} testID="resend-confirmation" />
      {done ? <Text accessibilityLiveRegion="polite" style={type.small}>{sent}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  link: { color: color.red, textDecorationLine: 'underline', fontFamily: font.medium },
  tabs: { flexDirection: 'row', gap: space.xl, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line, marginBottom: space.lg },
  tab: { minHeight: TOUCH, justifyContent: 'center' },
  tabBar: { position: 'absolute', left: 0, right: 0, bottom: -1, height: 3, backgroundColor: color.red },
  show: { position: 'absolute', right: space.sm, top: type.label.lineHeight + space.xs, height: TOUCH + 2, paddingHorizontal: space.sm, justifyContent: 'center' },
  check: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start', minHeight: TOUCH, paddingVertical: space.sm },
  box: { width: 26, height: 26, borderRadius: radius.badge + 3, borderWidth: 2, borderColor: color.muted, alignItems: 'center', justifyContent: 'center' },
  option: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start', borderWidth: 1.5, borderColor: color.line, borderRadius: radius.md, padding: space.md },
  radio: { width: 22, height: 22, borderRadius: radius.pill, borderWidth: 2, borderColor: color.muted, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  dot: { width: 10, height: 10, borderRadius: radius.pill, backgroundColor: color.red }
});
