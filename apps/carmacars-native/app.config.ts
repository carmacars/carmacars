import { existsSync } from 'node:fs';
import path from 'node:path';
import type { ExpoConfig } from 'expo/config';

// The CarmaCars app for iPhone and Android (release 48): native screens on the site's mobile API (/api/m/v1). The
// native projects are made from this file by `expo prebuild` in the build workflow (.github/workflows/apps-native.yml)
// and are never committed. docs/apps/native-publish.md lists what the owner sets up once.
//
// Values a build may set (all optional here, so `tsc` and the checks run without them):
//   APP_VERSION_NAME, APP_VERSION_CODE   the store version and the build number (the workflow's inputs)
//   APP_API_URL                          the site the app talks to (default https://carmacars.ca)
//   APP_APPLE_TEAM_ID                    the Apple Developer Team ID
//   GoogleService-Info.plist, google-services.json   written beside this file from GitHub secrets (never committed)
const SITE = 'carmacars.ca';
const APP_ID = 'ca.carmacars.app';
const version = /^\d+\.\d+\.\d+$/.test(process.env.APP_VERSION_NAME ?? '') ? process.env.APP_VERSION_NAME! : '1.0.0';
const build = /^\d{1,9}$/.test(process.env.APP_VERSION_CODE ?? '') ? Number(process.env.APP_VERSION_CODE) : 1;
const here = (f: string) => path.join(__dirname, f);
const iosFirebase = existsSync(here('GoogleService-Info.plist')) ? './GoogleService-Info.plist' : undefined;
const androidFirebase = existsSync(here('google-services.json')) ? './google-services.json' : undefined;
// the pages the app shows natively; any other page of the site opens in the in-app browser
// REQ-844 slice 1: the links an email or a text sends a renter, signer, applicant or guest open the native screen too
const APP_LINK_PATHS = ['/cars', '/account', '/owner', '/staff', '/admin', '/app', '/sign-in', '/book', '/my-request', '/saved', '/auth/callback', '/update-password',
  '/reset-password', '/link-expired', '/two-step', '/verify', '/careers/book', '/careers/interview', '/careers/sales-yes', '/call/i', '/pay/', '/review/', '/returned/',
  '/sign/', '/gift-cards/card', '/meet/', '/unsubscribe'];
// the phone's location questions (store review reads these): what it is for, and never off duty
// REQ-844, REQ-1122: the microphone, for voice messages, dictation and calls (every plugin that asks gets the same sentence)
const CAMERA = 'CarmaCars uses the camera for your driver\'s licence, your selfie, and photos of the car at pickup and return.';
const MIC = 'CarmaCars uses the microphone when you record a voice message or dictate, and for calls, meetings and interviews.';
const LOC_IN_USE = 'CarmaCars uses your location to clock staff in and out at the car, to record where an agreement was signed, and to show you on the team\'s live map only while you are on shift or on a job, or around your pickup or return.';
const LOC_ALWAYS = 'CarmaCars staff keep sharing their location with the team\'s live map while on shift or on an active job, also with the app closed. It is never taken off duty, and you can turn it off in Profile, Location on the live map.';

const config: ExpoConfig = {
  name: 'CarmaCars',
  slug: 'carmacars',
  owner: undefined,
  scheme: 'carmacars',
  version,
  // REQ-855: iPad, landscape, split view and foldables; layouts adapt (src/ui/layout.tsx)
  orientation: 'default',
  userInterfaceStyle: 'light',
  icon: './assets/icon.png',
  backgroundColor: '#ffffff',
  primaryColor: '#d0111b',
  ios: {
    bundleIdentifier: APP_ID,
    buildNumber: String(build),
    supportsTablet: true,
    appleTeamId: process.env.APP_APPLE_TEAM_ID || undefined,
    googleServicesFile: iosFirebase,
    // links to the site open the app; passwords and passkeys saved for the site work in the app
    associatedDomains: [`applinks:${SITE}`, `applinks:www.${SITE}`, `webcredentials:${SITE}`],
    // REQ-1122: Apple Pay in the card sheet only once the merchant ID exists (Apple account + Airwallex certificate)
    // REQ-1364: Apple's live alert service, said here because expo-widgets writes 'development' when nobody did, which wins over the
    // other plugins and no alert reaches a store build
    // time-sensitive (REQ-1560): the site marks an urgent alert so; without this an iPhone holds it back in a Focus like any other
    entitlements: { 'aps-environment': 'production', 'com.apple.developer.usernotifications.time-sensitive': true, ...(process.env.APP_APPLE_PAY_MERCHANT ? { 'com.apple.developer.in-app-payments': [process.env.APP_APPLE_PAY_MERCHANT] } : {}) },
    infoPlist: {
      // the clock, signal and battery are white on the app's black header: built with Apple's iOS 27 kit a phone asks each
      // screen, no longer the app as a whole (seen on the Simulator Dec 24: black on black)
      UIViewControllerBasedStatusBarAppearance: true, UIStatusBarStyle: 'UIStatusBarStyleLightContent',
      CFBundleDevelopmentRegion: 'en_CA',
      // REQ-1031: the name under the icon is just CarmaCars; "car rental" is only in the App Store subtitle
      CFBundleDisplayName: 'CarmaCars',
      // export compliance: only the system's own encryption (HTTPS, the keychain), so no yearly report and no question at each upload
      ITSAppUsesNonExemptEncryption: false,
      NSCameraUsageDescription: CAMERA,
      NSPhotoLibraryUsageDescription: 'CarmaCars lets you choose a photo of your licence or of the car from your library.',
      NSLocationWhenInUseUsageDescription: LOC_IN_USE,
      // r48 (3350): staff on shift or on a job keep the live map current with the app closed (the phone shows its blue pill)
      NSLocationAlwaysAndWhenInUseUsageDescription: LOC_ALWAYS,
      NSFaceIDUsageDescription: 'Unlock CarmaCars with Face ID.',
      // REQ-844: the team's video calls (Admin call, town hall, meetings, interviews) in the app, as on the website
      NSMicrophoneUsageDescription: MIC,
      UIBackgroundModes: ['remote-notification', 'location'],
      LSApplicationQueriesSchemes: ['tel', 'sms', 'mailto']
    },
    // Apple's privacy manifest: no tracking; what the app collects and why; the system APIs it touches and the reasons
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyTrackingDomains: [],
      NSPrivacyCollectedDataTypes: [
        ...['NSPrivacyCollectedDataTypeName', 'NSPrivacyCollectedDataTypeEmailAddress', 'NSPrivacyCollectedDataTypePhoneNumber', 'NSPrivacyCollectedDataTypePhysicalAddress',
          'NSPrivacyCollectedDataTypePhotosorVideos', 'NSPrivacyCollectedDataTypeSensitiveInfo', 'NSPrivacyCollectedDataTypeOtherUserContent', 'NSPrivacyCollectedDataTypeUserID',
          'NSPrivacyCollectedDataTypePurchaseHistory', 'NSPrivacyCollectedDataTypeAudioData', 'NSPrivacyCollectedDataTypePaymentInfo', 'NSPrivacyCollectedDataTypePreciseLocation', 'NSPrivacyCollectedDataTypeDeviceID']
          .map((t) => ({ NSPrivacyCollectedDataType: t, NSPrivacyCollectedDataTypeLinked: true, NSPrivacyCollectedDataTypeTracking: false,
            NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'] })),
        // an error report (src/logic/report-error.ts) carries the screen and the app version, no account
        { NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypeCrashData', NSPrivacyCollectedDataTypeLinked: false, NSPrivacyCollectedDataTypeTracking: false,
          NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'] }
      ],
      NSPrivacyAccessedAPITypes: [
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['CA92.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp', NSPrivacyAccessedAPITypeReasons: ['C617.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategorySystemBootTime', NSPrivacyAccessedAPITypeReasons: ['35F9.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryDiskSpace', NSPrivacyAccessedAPITypeReasons: ['E174.1'] }
      ]
    }
  },
  android: {
    package: APP_ID,
    versionCode: build,
    googleServicesFile: androidFirebase,
    adaptiveIcon: { foregroundImage: './assets/icon-foreground.png', backgroundImage: './assets/icon-background.png', backgroundColor: '#E30613' },
    // r48 (3350): the live map; background location only for staff on shift or on a job, with the foreground-service notice
    permissions: ['CAMERA', 'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'ACCESS_BACKGROUND_LOCATION', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_LOCATION',
      'POST_NOTIFICATIONS', 'USE_BIOMETRIC', 'USE_FINGERPRINT', 'VIBRATE',
      // REQ-844: the microphone for video calls only (asked when a call starts)
      'RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS'],
    blockedPermissions: ['android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE', 'android.permission.SYSTEM_ALERT_WINDOW',
      // REQ-1122: nothing plays with the app closed, and Add to calendar opens the phone's own sheet: Google Play asks no declaration
      'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK', 'android.permission.READ_CALENDAR', 'android.permission.WRITE_CALENDAR'],
    intentFilters: [{
      action: 'VIEW', autoVerify: true, category: ['BROWSABLE', 'DEFAULT'],
      data: [SITE, `www.${SITE}`].flatMap((host) => APP_LINK_PATHS.map((pathPrefix) => ({ scheme: 'https', host, pathPrefix })))
    }]
  },
  plugins: [
    // first in the list, so its changes run last and see what every other plugin added (with-carmacars.js)
    './plugins/with-carmacars.js',
    'expo-router',
    ['expo-splash-screen', { image: './assets/splash-mark.png', imageWidth: 220, resizeMode: 'contain', backgroundColor: '#0a0a0a' }],
    'expo-secure-store',
    ['expo-local-authentication', { faceIDPermission: 'Unlock CarmaCars with Face ID.' }],
    ['expo-image-picker', { cameraPermission: CAMERA,
      photosPermission: 'CarmaCars lets you choose a photo of your licence or of the car from your library.', microphonePermission: MIC }],
    // REQ-844: the VIN barcode scanner (src/ui/vin-scan.tsx); the camera records no sound
    ['expo-camera', { cameraPermission: CAMERA, recordAudioAndroid: false }],
    ['expo-location', { locationWhenInUsePermission: LOC_IN_USE,
      locationAlwaysAndWhenInUsePermission: LOC_ALWAYS, locationAlwaysPermission: LOC_ALWAYS,
      isIosBackgroundLocationEnabled: true, isAndroidBackgroundLocationEnabled: true, isAndroidForegroundServiceEnabled: true }],
    ['expo-notifications', { icon: './assets/notification/icon.png', color: '#d0111b', defaultChannel: 'alerts' }],
    // Firebase on iPhone (react-native-firebase 27, Swift Package based) needs dynamic frameworks: static linkage fails pod install; both platforms build with the new architecture (React Native's default)
    ['expo-build-properties', { ios: { useFrameworks: 'dynamic', deploymentTarget: '16.4' }, android: { minSdkVersion: 28 } }],
    ...(iosFirebase || androidFirebase ? ['@react-native-firebase/app', '@react-native-firebase/messaging'] : []),
    // REQ-844: the live map (the site's own MapLibre tiles), video calls (LiveKit, as on the site), recordings, lessons
    '@maplibre/maplibre-react-native',
    '@livekit/react-native-expo-plugin',
    ['@config-plugins/react-native-webrtc', { cameraPermission: 'CarmaCars uses the camera when you turn it on in a team call, a meeting or an interview.',
      microphonePermission: MIC }],
    ['expo-audio', { microphonePermission: MIC }],
    'expo-video',
    // REQ-844: staff phone lines and the voice self check (Twilio, as the site's browser phone), calls answered through CallKit
    ['@twilio/voice-react-native-sdk', { microphoneUsageDescription: MIC, apsEnvironment: 'production' }],
    // REQ-1123: the home and lock screen widget (src/widgets/glance.*.tsx) on iPhone and Android, and the trip's Live
    // Activity in the Dynamic Island (src/widgets/trip.ios.tsx, registered at runtime, so not listed here)
    // REQ-1364: enablePushNotifications gives each Dynamic Island card its push address and the phone its start address. Without it
    // (every build until Dec 25) the site could neither start nor change a card.
    ['expo-widgets', { enableAndroid: true, enablePushNotifications: true, widgets: [{ name: 'Glance', displayName: 'CarmaCars', description: 'Your day at a glance, with your car.',
      // initialLayout: the widget's look and starting words are built into the app, so the widget gallery and a widget
      // added before the app has opened show the branded card, never a blank one (the owner Dec 13: "shows blank")
      ios: { supportedFamilies: ['systemSmall', 'systemMedium', 'systemLarge', 'accessoryCircular', 'accessoryRectangular', 'accessoryInline'], initialLayout: 'src/widgets/glance.ios.tsx',
        // REQ-1369: the look draws to the edge and keeps its own margins; Edit Widget > Show lists the signed-in person's own choices
        // (src/widgets/sync.ts fills them after sign-in and clears them at sign-out, then only Automatic is left)
        // Apple's sheet writes the stored value itself beside Show, so the value is the plain name, never a code word ("auto")
        contentMarginsDisabled: true,
        configuration: { title: 'CarmaCars', description: 'Choose what this widget shows.', parameters: { show: { title: 'Show', type: 'enum', dynamic: true, values: [{ name: 'Automatic', value: 'Automatic' }], default: 'Automatic' } } } },
      android: { minWidth: 180, minHeight: 110, targetCellWidth: 4, targetCellHeight: 2, resizeMode: 'both', initialLayout: 'src/widgets/glance.android.tsx' } }] }],
    // REQ-1122: Add to calendar straight into the phone's calendar (the system's own event sheet)
    ['expo-calendar', { writeOnlyAccess: true, calendarPermission: 'CarmaCars adds your pickup, return or meeting to your calendar when you ask it to.', writeOnlyCalendarPermission: 'CarmaCars adds your pickup, return or meeting to your calendar when you ask it to.', remindersPermission: false }],
    // REQ-1122: the app icon's long-press shortcuts (src/ui/shortcuts.ts)
    'expo-quick-actions',
  ],
  experiments: { typedRoutes: false },
  extra: {
    apiUrl: (process.env.APP_API_URL || `https://${SITE}`).replace(/\/$/, ''),
    siteHosts: [SITE, `www.${SITE}`]
  }
};

export default config;
