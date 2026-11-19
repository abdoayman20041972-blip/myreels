/**
 * v6.10 — withNoAudioCapture: block PLAYBACK CAPTURE of the app's audio.
 *
 * `android:allowAudioPlaybackCapture` defaults to TRUE since Android 10
 * (API 29): any screen/audio recorder that targets the "internal audio"
 * source may capture this app's output. Setting it to "false" on the
 * `<application>` tag is the documented, per-app switch for the whole
 * feature — every recorder on the Play Store goes through it, so this one
 * line blocks them all without touching expo-video's AudioAttributes.
 *
 * Honest limits (also stated to the user):
 * - Takes effect only in a NEW BUILD via EAS (a config plugin runs at
 *   prebuild time; an OTA update cannot change the AndroidManifest).
 * - Android 10+ only — below that, third-party apps could never capture
 *   internal audio anyway.
 * - It does NOT stop a recorder's MICROPHONE from hearing the phone's
 *   speaker (acoustic leakage); no software flag can.
 * - Independent of the FLAG_SECURE screenshot blocking already enforced by
 *   expo-screen-capture in src/app/_layout.tsx.
 */
const { withAndroidManifest } = require('@expo/config-plugins');

const withNoAudioCapture = (config) => {
  return withAndroidManifest(config, (config) => {
    const application = config.modResults.manifest.application?.[0];
    if (!application) {
      return config;
    }
    application.$ = {
      ...application.$,
      'android:allowAudioPlaybackCapture': 'false',
    };
    return config;
  });
};

module.exports = withNoAudioCapture;
