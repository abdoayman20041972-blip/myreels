/**
 * v5.4 — the share-receiver plugin: a standalone transparent
 * ShareReceiverActivity owns the share sheet (bottom «تنزيل» card over the
 * sharing app), and MainActivity goes back to (almost) stock. What must
 * hold:
 *  - ShareReceiverActivity registers with exported=true, its own framework
 *    translucent theme, SEND/SEND_MULTIPLE (text/plain) filters, and NO
 *    taskAffinity / launchMode / screenOrientation;
 *  - MainActivity loses the SEND filters and keeps everything else (its
 *    theme attribute is never touched — the v5.3.1/v5.3.2 crash lesson);
 *  - the generated MainActivity keeps ONLY the moveTaskToBack back
 *    override — no setTheme, no relaunch, no intent rewriting;
 *  - the generated Kotlin lands in the right package and hands off via
 *    myreels://share-in?go=1 to MainActivity;
 *  - everything is idempotent across repeated prebuild runs.
 *
 * expo/config-plugins is mocked at the module boundary: the pure functions
 * under test never call it, and the mock keeps jest from pulling the real
 * package in.
 */

jest.mock('expo/config-plugins', () => ({
  withAndroidManifest: (config: unknown) => config,
  withAndroidStyles: (config: unknown) => config,
  withMainActivity: (config: unknown) => config,
  withDangerousMod: (config: unknown) => config,
}));

const {
  buildShareReceiverKotlin,
  applyShareReceiverToManifest,
  ensureShareReceiverStyle,
  simplifyMainActivity,
} = require('../../plugins/share-intent');

/** Loose manifest shapes: the plugin (required as plain JS) treats these
 * as untyped config AST nodes, and the fixtures must stay indexable by
 * whatever attribute the assertions touch. */
type Attrs = Record<string, string | undefined>;
type IntentFilter = {
  action?: { $: { 'android:name': string } }[];
  category?: { $: { 'android:name': string } }[];
  data?: { $: Record<string, string> }[];
};
type ActivityNode = { $?: Attrs; 'intent-filter'?: IntentFilter[] };
type ManifestDoc = { manifest: { application: { $?: Attrs; activity?: ActivityNode[] }[] } };

const MAIN_THEME = '@style/Theme.App.SplashScreen';

/** An Expo-like manifest whose MainActivity still carries the v5.3.x SEND
 * filters (the shape the previous plugin version produced). */
function manifestFixture(): ManifestDoc {
  return {
    manifest: {
      application: [
        {
          $: { 'android:name': '.MainApplication' },
          activity: [
            {
              $: {
                'android:name': '.MainActivity',
                'android:exported': 'true',
                'android:launchMode': 'singleTask',
                'android:screenOrientation': 'portrait',
                'android:theme': MAIN_THEME,
              },
              'intent-filter': [
                {
                  action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
                  category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }],
                },
                {
                  action: [{ $: { 'android:name': 'android.intent.action.SEND' } }],
                  category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
                  data: [{ $: { 'android:mimeType': 'text/plain' } }],
                },
                {
                  action: [{ $: { 'android:name': 'android.intent.action.SEND_MULTIPLE' } }],
                  category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
                  data: [{ $: { 'android:mimeType': 'text/plain' } }],
                },
                {
                  action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
                  category: [
                    { $: { 'android:name': 'android.intent.category.DEFAULT' } },
                    { $: { 'android:name': 'android.intent.category.BROWSABLE' } },
                  ],
                  data: [{ $: { 'android:scheme': 'myreels' } }],
                },
              ],
            },
          ],
        },
      ],
    },
  };
}

const activitiesOf = (manifest: ManifestDoc): ActivityNode[] =>
  manifest.manifest.application[0].activity ?? [];

const findActivity = (manifest: ManifestDoc, suffix: string): ActivityNode | undefined =>
  activitiesOf(manifest).find((a) => String(a?.$?.['android:name'] ?? '').endsWith(suffix));

const actionsOf = (activity?: ActivityNode): string[] =>
  (activity?.['intent-filter'] ?? []).flatMap((f) => (f.action ?? []).map((a) => a.$['android:name']));

/** The SDK 58 MainActivity.kt template shape AFTER expo-splash-screen runs
 * (setTheme commented out) — what withMainActivity hands this plugin. */
const TEMPLATE_MAIN_ACTIVITY = `package com.abdo.myreels

import android.os.Build
import android.os.Bundle

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

import expo.modules.ReactActivityDelegateWrapper

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // Set the theme to AppTheme BEFORE onCreate to support
    // coloring the background, status bar, and navigation bar.
    // This is required for expo-splash-screen.
    // setTheme(R.style.AppTheme);
    super.onCreate(null)
  }

  override fun getMainComponentName(): String = "main"

  override fun createReactActivityDelegate(): ReactActivityDelegate {
    return ReactActivityDelegateWrapper(
          this,
          BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
          object : DefaultReactActivityDelegate(
              this,
              mainComponentName,
              fabricEnabled
          ){})
  }

  /**
    * Align the back button behavior with Android S
    * where moving root activities to background instead of finishing activities.
    */
  override fun invokeDefaultOnBackPressed() {
      if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
          if (!moveTaskToBack(false)) {
              // For non-root activities, use the default implementation to finish them.
              super.invokeDefaultOnBackPressed()
          }
          return
      }

      // Use the default back button implementation on Android S
      // because it's doing more than [Activity.moveTaskToBack] in fact.
      super.invokeDefaultOnBackPressed()
  }
}
`;

describe('applyShareReceiverToManifest — the manifest surgery', () => {
  it('registers ShareReceiverActivity with exported=true, its own theme and the SEND filters', () => {
    const manifest = manifestFixture();
    applyShareReceiverToManifest(manifest);

    const receiver = findActivity(manifest, '.ShareReceiverActivity');
    expect(receiver).toBeTruthy();
    expect(receiver?.$?.['android:exported']).toBe('true');
    expect(receiver?.$?.['android:theme']).toBe('@style/MyReels.ShareReceiver');
    expect(receiver?.$?.['android:excludeFromRecents']).toBe('true');
    expect(actionsOf(receiver)).toEqual([
      'android.intent.action.SEND',
      'android.intent.action.SEND_MULTIPLE',
    ]);
    const filters = receiver?.['intent-filter'] ?? [];
    for (const f of filters) {
      expect(f.category?.[0]?.$['android:name']).toBe('android.intent.category.DEFAULT');
      expect(f.data?.[0]?.$['android:mimeType']).toBe('text/plain');
    }
  });

  it('forbids taskAffinity / launchMode / screenOrientation on the receiver (task stays the sharing app\'s)', () => {
    const manifest = manifestFixture();
    applyShareReceiverToManifest(manifest);
    const attrs = findActivity(manifest, '.ShareReceiverActivity')?.$ ?? {};
    expect(attrs['android:taskAffinity']).toBeUndefined();
    expect(attrs['android:launchMode']).toBeUndefined();
    expect(attrs['android:screenOrientation']).toBeUndefined();
    expect(attrs['android:configChanges']).toContain('orientation');
  });

  it('moves SEND/SEND_MULTIPLE OFF MainActivity and keeps everything else (theme untouched)', () => {
    const manifest = manifestFixture();
    applyShareReceiverToManifest(manifest);

    const main = findActivity(manifest, '.MainActivity');
    const actions = actionsOf(main);
    expect(actions).not.toContain('android.intent.action.SEND');
    expect(actions).not.toContain('android.intent.action.SEND_MULTIPLE');
    // the launcher + deep-link filters survive
    expect(actions).toContain('android.intent.action.MAIN');
    expect(actions).toContain('android.intent.action.VIEW');
    // the v5.3.1/v5.3.2 lesson: the launch theme is NEVER touched
    expect(main?.$?.['android:theme']).toBe(MAIN_THEME);
    expect(main?.$?.['android:launchMode']).toBe('singleTask');
    expect(main?.$?.['android:screenOrientation']).toBe('portrait');
  });

  it('«My Reels» appears exactly once in the share sheet (only one SEND holder)', () => {
    const manifest = manifestFixture();
    applyShareReceiverToManifest(manifest);
    const sendHolders = activitiesOf(manifest).filter((a) => {
      const acts = actionsOf(a);
      return (
        acts.includes('android.intent.action.SEND') || acts.includes('android.intent.action.SEND_MULTIPLE')
      );
    });
    expect(sendHolders).toHaveLength(1);
    expect(String(sendHolders[0]?.$?.['android:name'])).toBe('.ShareReceiverActivity');
  });

  it('is idempotent (applying twice equals applying once)', () => {
    const once = manifestFixture();
    applyShareReceiverToManifest(once);
    const twice = applyShareReceiverToManifest(once);
    expect(twice).toBe(once);
    expect(activitiesOf(once)).toHaveLength(2);
  });

  it('handles a single-activity (non-array) application node', () => {
    const manifest = {
      manifest: {
        application: {
          $: { 'android:name': '.MainApplication' },
          activity: {
            $: { 'android:name': '.MainActivity', 'android:exported': 'true' },
            'intent-filter': [
              {
                action: [{ $: { 'android:name': 'android.intent.action.SEND' } }],
                category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
                data: [{ $: { 'android:mimeType': 'text/plain' } }],
              },
            ],
          },
        },
      },
    };
    applyShareReceiverToManifest(manifest);
    const app = (manifest as unknown as { manifest: { application: { activity: ActivityNode[] } } }).manifest
      .application;
    expect(Array.isArray(app.activity)).toBe(true);
    expect(app.activity).toHaveLength(2);
    expect(actionsOf(app.activity[0])).toEqual([]);
    expect(actionsOf(app.activity[1])).toContain('android.intent.action.SEND');
  });
});

describe('ensureShareReceiverStyle — the standalone translucent theme', () => {
  it('adds MyReels.ShareReceiver on a framework parent with the translucency items', () => {
    const styles = [{ $: { name: 'AppTheme', parent: 'Theme.AppCompat.DayNight.NoActionBar' }, item: [] }];
    ensureShareReceiverStyle(styles);
    const theme = styles.find((s) => s?.$?.name === 'MyReels.ShareReceiver');
    expect(theme?.$?.parent).toBe('@android:style/Theme.Translucent.NoTitleBar');
    const items = Object.fromEntries((theme?.item ?? []).map((i: { $: { name: string }; _: string }) => [i.$['name'], i._]));
    expect(items['android:windowIsTranslucent']).toBe('true');
    expect(items['android:windowBackground']).toBe('@android:color/transparent');
    expect(items['android:backgroundDimEnabled']).toBe('true');
    expect(items['android:windowNoTitle']).toBe('true');
  });

  it('is idempotent (never duplicates the style)', () => {
    const styles: unknown[] = [];
    ensureShareReceiverStyle(styles as never);
    ensureShareReceiverStyle(styles as never);
    const named = (styles as { $: { name: string } }[]).filter((s) => s.$?.name === 'MyReels.ShareReceiver');
    expect(named).toHaveLength(1);
  });
});

describe('simplifyMainActivity — the ONLY MainActivity change', () => {
  it('replaces the template back override with moveTaskToBack(true) and injects nothing else', () => {
    const out = simplifyMainActivity(TEMPLATE_MAIN_ACTIVITY);
    expect(out).toContain('moveTaskToBack(true)');
    // the template's finishing override is gone
    expect(out).not.toContain('Build.VERSION_CODES.R');
    // rejected-attempt leftovers never appear as ACTIVE code (the
    // template's own "// setTheme(R.style.AppTheme);" comment survives —
    // the splash plugin put it there).
    const activeCode = out.replace(/^\s*\/\/.*$/gm, '');
    expect(activeCode).not.toContain('setTheme(');
    expect(activeCode).not.toContain('relaunchWith');
    expect(activeCode).not.toContain('shareInDeeplink');
    expect(activeCode).not.toContain('forwardColdShare');
    expect(activeCode).not.toContain('onNewIntent');
    // the template's own parts survive
    expect(out).toContain('class MainActivity : ReactActivity()');
    expect(out).toContain('createReactActivityDelegate');
    expect(out).toContain('super.onCreate(null)');
  });

  it('adds the override when the template has none', () => {
    const bare = 'class MainActivity : ReactActivity() {\n  override fun getMainComponentName(): String = "main"\n}\n';
    const out = simplifyMainActivity(bare);
    expect(out).toContain('moveTaskToBack(true)');
  });

  it('is idempotent (patching twice equals patching once)', () => {
    const once = simplifyMainActivity(TEMPLATE_MAIN_ACTIVITY);
    const twice = simplifyMainActivity(once);
    expect(twice).toBe(once);
  });
});

describe('buildShareReceiverKotlin — the generated card activity', () => {
  const kotlin = buildShareReceiverKotlin('com.abdo.myreels');

  it('lands in the right package as a plain Activity', () => {
    expect(kotlin).toContain('package com.abdo.myreels');
    expect(kotlin).toContain('class ShareReceiverActivity : Activity()');
    // no androidx / AppCompat dependency — framework Views only (the word
    // may appear inside explanatory comments, the CODE must not use it)
    const activeCode = kotlin.replace(/^\s*(\/\/|\*).*$/gm, '');
    expect(activeCode).not.toContain('AppCompat');
    expect(activeCode).not.toContain('androidx');
  });

  it('hands off to MainActivity with go=1 and the raw text', () => {
    expect(kotlin).toContain('"myreels://share-in?go=1&text="');
    expect(kotlin).toContain('"$packageName.MainActivity"');
    expect(kotlin).toContain('Intent.FLAG_ACTIVITY_NEW_TASK');
    expect(kotlin).toContain('URLEncoder.encode(rawText.take(2000), "UTF-8")');
  });

  it('closes on outside touch / back, never sets a theme or orientation', () => {
    expect(kotlin).toContain('setFinishOnTouchOutside(true)');
    expect(kotlin).toContain('finish()');
    const activeCode = kotlin.replace(/^\s*(\/\/|\*).*$/gm, '');
    expect(activeCode).not.toContain('setTheme');
    expect(activeCode).not.toContain('screenOrientation');
  });

  it('carries the Arabic strings and theme colors copied from the JS tokens', () => {
    expect(kotlin).toContain('تنزيل إلى MyReels');
    expect(kotlin).toContain('تنزيل (%1)');
    expect(kotlin).toContain('لم يتم العثور على رابط في المحتوى المشترك');
    expect(kotlin).toContain('+ %1 روابط أخرى');
    expect(kotlin).toContain('0xFF1C1C1F'); // colors.elevated
    expect(kotlin).toContain('0xFFFF3B5C'); // colors.accent
  });

  it('keeps the escape sequences intact through the JS template literal', () => {
    // The Kotlin source is built inside a JS template literal — a single
    // backslash there is EATEN by JS (the shipped v5.4 first pass emitted
    // "[^s]" instead of "[^\s]", silently breaking URL detection). The
    // generated file must carry the real Kotlin escapes.
    expect(kotlin).toContain('Regex("""https?://[^\\s]+""")');
    expect(kotlin).toContain('joinToString("\\n")');
  });
});
