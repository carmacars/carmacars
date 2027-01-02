import { Alert } from 'react-native';
import { getFlag, setFlag } from '@/native';

// App Store rule 5.1.2(i): before something a person sends is read by another company's AI, the app says what is sent and to
// whom, and asks. Asked once for each kind; "Not now" sends nothing and asks again the next time.
export type AiUse = 'licence' | 'chat' | 'voice' | 'dash';
const WHO = 'an AI service that Cloudflare runs for us';
const ASK: Record<AiUse, { title: string; body: string }> = {
  licence: { title: 'Check your licence with AI?', body: `Your licence and selfie photos can be read by ${WHO}: your name, date of birth, licence number, dates and whether the photos match. Our staff can check the result. See our Privacy policy.` },
  chat: { title: 'Chat with our AI assistant?', body: `An automated assistant answers first. What you write here can be sent to ${WHO}. You can ask for a person at any time. See our Privacy policy.` },
  voice: { title: 'Turn your voice into text with AI?', body: `Your recording is sent to ${WHO}, which writes down the words. We do not keep the recording.` },
  dash: { title: 'Read the dashboard with AI?', body: `Your photo of the dashboard is sent to ${WHO}, which reads the kilometres and the fuel for you. You can also type them yourself. See our Privacy policy.` }
};
/** What a screen says when the person chose Not now: another way that uses no AI. */
export const AI_NO: Record<AiUse, string> = {
  licence: 'Nothing was sent. Contact us and our team will help you another way.',
  chat: 'Nothing was sent. You can also call or email us from Contact us.',
  voice: 'Nothing was recorded. Type it instead.',
  dash: 'The photo is saved and was not read. Type the kilometres and the fuel.'
};

export async function mayUseAi(use: AiUse): Promise<boolean> {
  const flag = `ai.ok.${use}`;
  if ((await getFlag(flag)) === '1') return true;
  const yes = await new Promise<boolean>((done) => {
    Alert.alert(ASK[use].title, ASK[use].body, [{ text: 'Not now', style: 'cancel', onPress: () => done(false) }, { text: 'Allow', onPress: () => done(true) }],
      { cancelable: true, onDismiss: () => done(false) });
  });
  if (yes) await setFlag(flag, '1');
  return yes;
}
