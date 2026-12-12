// What the generated Android project needs beyond the Expo plugins: the phone's backups never carry the app's data (the
// session lives in the Keystore and must not move to another phone), no clear-text traffic, and the "can this phone
// call or text" question Android 11 and later only answers for declared intents.
// One AudioSwitch on Android: LiveKit (team calls) ships its fork of Twilio's AudioSwitch (com.github.davidliu) and the Twilio
// Voice SDK (phone calls) pulls com.twilio:audioswitch, the same classes twice, so the release build stops at
// checkReleaseDuplicateClasses. The app keeps the fork, which keeps the original API the Voice SDK calls.
const { withAndroidManifest, withAppBuildGradle, withGradleProperties } = require('expo/config-plugins');

// R8 on the release build runs out of Gradle's default 2 GB heap (android-test run 25: Java heap space)
const withBigHeap = (config) => withGradleProperties(config, (c) => {
  const p = c.modResults.find((x) => x.type === 'property' && x.key === 'org.gradle.jvmargs');
  const v = '-Xmx6g -XX:MaxMetaspaceSize=1g -Dfile.encoding=UTF-8';
  if (p) p.value = v; else c.modResults.push({ type: 'property', key: 'org.gradle.jvmargs', value: v });
  return c;
});

const ONE_AUDIOSWITCH = "\n// with-carmacars: one AudioSwitch (LiveKit's fork)\nconfigurations.all { exclude group: 'com.twilio', module: 'audioswitch' }\n";
const withOneAudioSwitch = (config) => withAppBuildGradle(config, (c) => {
  if (!c.modResults.contents.includes('one AudioSwitch')) c.modResults.contents += ONE_AUDIOSWITCH;
  return c;
});

module.exports = function withCarmaCars(config) {
  return withAndroidManifest(withBigHeap(withOneAudioSwitch(config)), (c) => {
    const manifest = c.modResults.manifest;
    const app = manifest.application?.[0];
    if (app) {
      app.$['android:allowBackup'] = 'false';
      app.$['android:usesCleartextTraffic'] = 'false';
      // expo-notifications and React Native Firebase messaging both set the alert channel and colour: the app's own win
      manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
      const WIN = { 'com.google.firebase.messaging.default_notification_channel_id': 'android:value', 'com.google.firebase.messaging.default_notification_color': 'android:resource', 'com.google.firebase.messaging.default_notification_icon': 'android:resource' };
      for (const m of app['meta-data'] ?? []) { const w = WIN[m.$['android:name']]; if (w) m.$['tools:replace'] = w; }
    }
    const want = [['android.intent.action.DIAL', 'tel'], ['android.intent.action.SENDTO', 'smsto'], ['android.intent.action.SENDTO', 'mailto']];
    const queries = (manifest.queries ??= [{}]);
    const q = queries[0];
    q.intent = [...(q.intent ?? []), ...want.map(([action, scheme]) => ({ action: [{ $: { 'android:name': action } }], data: [{ $: { 'android:scheme': scheme } }] }))];
    return c;
  });
};
