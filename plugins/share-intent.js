const { withAndroidManifest, withAndroidStyles, withMainActivity } = require('expo/config-plugins');

/**
 * MyReels share-in (v5.3.3) — makes the app a share-sheet target for plain
 * text AND runs the share flow on a dedicated full-screen page:
 *
 *  ── what the user sees ────────────────────────────────────────────────
 *  Share a reel in ANY app (Instagram, Chrome, TikTok...) -> pick «My
 *  Reels» -> the share-in page opens with the download pill on the dark
 *  app background -> press تنزيل -> the task moves BEHIND the sharing app
 *  and the queue keeps downloading; success/failure arrives as a
 *  notification.
 *
 *  ── how it works ──────────────────────────────────────────────────────
 *  1. ACTION_SEND / ACTION_SEND_MULTIPLE intent filters (manifest below).
 *  2. The shared text is rewritten into a myreels://share-in?text=… deep
 *     link so the JS layer receives it through the standard Linking
 *     pipeline — no native module, no extra JS dependency.
 *     - COLD START (onCreate): the activity intent is REPLACED (setIntent)
 *       before React reads the initial URL.
 *     - WARM START (onNewIntent): the rewritten ACTION_VIEW intent goes
 *       straight to super.onNewIntent() — no startActivity hop, immune to
 *       background-activity-launch restrictions.
 *  3. LAUNCH THEME = STOCK v5.3.0 (v5.3.3 lesson). v5.3.1/v5.3.2 put a
 *     TRANSLUCENT theme (MyReels.ShareOverlay) on MainActivity through the
 *     manifest, hoping the sharing app would stay visible behind the pill.
 *     On the user's real device (Android 12+, system crash dialog: "My
 *     Reels keeps stopping") the app then died at EVERY launch. No logcat
 *     is available to pin the frame, and window translucency is decided
 *     from the MANIFEST theme before the process even starts — a runtime
 *     setTheme() can neither create nor undo it — so the translucent
 *     window cannot be shipped safely without on-device diagnostics.
 *     v5.3.3 restores the launch config that ran crash-free all day in
 *     v5.3.0: the expo-splash-screen theme stays on the activity (opaque,
 *     postSplashScreenTheme -> AppTheme) and this plugin touches the
 *     manifest theme NOT AT ALL. The one addition: AppTheme gets
 *     windowBackground #050208, so the share-in page (which paints a
 *     transparent root while the pill session is live) and the pre-React
 *     frames both sit on the app's own dark color. The floating pill
 *     itself stays a tracked follow-up until it can be debugged on-device
 *     (adb logcat).
 *  4. BACK NEVER KILLS THE QUEUE: the default back action
 *     (invokeDefaultOnBackPressed — reached by hardware-back and by
 *     BackHandler.exitApp() from JS) calls moveTaskToBack() instead of
 *     finish(), so the process stays alive behind the sharing app and the
 *     download queue keeps running until its notification fires.
 *
 * The deep link opens the share-in page (src/app/share-in.tsx) and feeds
 * src/state/shareInStore.ts through the root layout listener.
 */

/**
 * v5.3.3 — dark window background for the app theme.
 *
 * The expo template's AppTheme has NO android:windowBackground, so the
 * window falls back to the stock AppCompat surface. We pin it to the app's
 * own #050208 so that:
 *   - the frame between the splash hiding and React painting stays dark, and
 *   - the share-in page (transparent root while the pill session is live,
 *     see src/app/_layout.tsx) sits on the app's dark color instead of the
 *     default surface — v5.3.0's look, kept without any translucent-window
 *     experiments (see the v5.3.3 note in the file header).
 *
 * Done through the withAndroidStyles BASE MOD (the same mechanism the
 * splash plugin itself uses), NOT a dangerous-mod file write: during
 * prebuild the splash plugin rewrites values/styles.xml from its own
 * in-memory copy AFTER the dangerous phase, which silently obliterates any
 * raw file edit made there (the v5.3.3 development lesson — a dangerous-mod
 * write of this very item kept vanishing). Registered last in app.json, this
 * mod sees the finalized styles AST and survives to the built APK.
 * Idempotent: overwrites the item if it already exists in AppTheme.
 */
const DARK_WINDOW_BACKGROUND = '#050208';

const HELPERS = `
  // v5.1 — share-in: rewrites an incoming ACTION_SEND / ACTION_SEND_MULTIPLE
  // text share into a myreels://share-in?text=… deep link so the JS layer
  // (expo-linking) receives it without any extra native module.
  private fun shareInDeeplink(intent: android.content.Intent): android.content.Intent {
    val texts = ArrayList<String>()
    if (intent.action == android.content.Intent.ACTION_SEND) {
      intent.getStringExtra(android.content.Intent.EXTRA_TEXT)?.let { texts.add(it) }
    } else if (intent.action == android.content.Intent.ACTION_SEND_MULTIPLE) {
      val list = intent.getCharSequenceArrayListExtra(android.content.Intent.EXTRA_TEXT)
      if (list != null) {
        for (c in list) texts.add(c.toString())
      }
    }
    if (texts.isEmpty()) return intent
    var encoded = java.net.URLEncoder.encode(texts.joinToString("\\n"), "UTF-8")
    if (encoded.length > 6000) encoded = encoded.substring(0, 6000)
    // v5.1.1 — pure data carrier: handed to super.onNewIntent() directly,
    // never started as an activity, so no flags or component are needed.
    return android.content.Intent(
      android.content.Intent.ACTION_VIEW,
      android.net.Uri.parse("myreels://share-in?text=" + encoded)
    )
  }

  // Cold start: replace the activity intent BEFORE React reads the initial URL.
  private fun forwardColdShare(intent: android.content.Intent?) {
    if (intent == null) return
    if (intent.action != android.content.Intent.ACTION_SEND &&
        intent.action != android.content.Intent.ACTION_SEND_MULTIPLE) return
    val rewritten = shareInDeeplink(intent)
    if (rewritten !== intent) setIntent(rewritten)
  }
`;

/**
 * The v5.3.1 onNewIntent override: a share is rewritten into the deep link
 * and handed to React; anything else passes through untouched. No theme
 * checks, no relaunch — the window is transparent for the activity's whole
 * life and React decides what to paint.
 */
const ON_NEW_INTENT = `
  // v5.3.1 — share-in warm start: deliver the rewritten deep link straight
  // to React's pipeline (same activity instance, no relaunch).
  override fun onNewIntent(intent: android.content.Intent) {
    val rewritten = shareInDeeplink(intent)
    if (rewritten !== intent) {
      setIntent(rewritten)
    }
    super.onNewIntent(if (rewritten !== intent) rewritten else intent)
  }
`;

/**
 * The v5.3 back override: every "default" back (hardware back declined by
 * JS, or BackHandler.exitApp() from the share pill) moves the task behind
 * the previous app instead of finishing the activity — the process keeps
 * the download queue alive behind Instagram.
 */
const ON_DEFAULT_BACK = `
  // v5.3 — BACK (and BackHandler.exitApp() from JS) sends the task behind
  // the previous app instead of killing the activity: the queue keeps
  // downloading and the settlement notification still fires.
  override fun invokeDefaultOnBackPressed() {
    moveTaskToBack(true)
  }
`;

function injectShareIntent(src) {
  if (src.includes('shareInDeeplink')) {
    return src; // already patched (idempotent across prebuild runs)
  }
  let out = src;
  // 0) Theme: NOT TOUCHED (v5.3.3). MainActivity keeps the theme the
  //    expo-splash-screen plugin gives it (Theme.App.SplashScreen ->
  //    postSplashScreenTheme -> AppTheme, opaque). v5.3.1/v5.3.2 replaced
  //    it with a translucent MyReels.ShareOverlay and the app died at every
  //    launch on the user's Android 12+ device; see the v5.3.3 note in the
  //    file header for why the translucent window is gone.

  // 1) onCreate — the cold-share rewrite right after super.onCreate(...).
  //    If the template ever drops its onCreate, add a full override instead.
  const onCreateRe = /(override fun onCreate\([^)]*\)\s*\{[\s\S]*?super\.onCreate\([^)]*\))/;
  if (onCreateRe.test(out)) {
    out = out.replace(
      onCreateRe,
      (m) => m.replace(/super\.onCreate\([^)]*\)/, (sup) => `${sup}\n    forwardColdShare(intent)`),
    );
  } else {
    out = out.replace(
      /(class MainActivity[^{]*\{)/,
      '$1\n\n  override fun onCreate(savedInstanceState: android.os.Bundle?) {\n' +
        '    super.onCreate(savedInstanceState)\n    forwardColdShare(intent)\n  }',
    );
  }

  // 2) onNewIntent — the template has none; add ours (v5.3.1 shape).
  if (!/override fun onNewIntent\(/.test(out)) {
    out = out.replace(
      /(class MainActivity[^{]*\{)/,
      '$1\n' + ON_NEW_INTENT,
    );
  } else {
    // An override exists in a custom template (the stock Expo template has
    // none): rewrite the share FIRST and deliver it to React, then fall
    // through to the template's own body with the original intent.
    out = out.replace(
      /(override fun onNewIntent\(([^)]*)\)\s*\{)/,
      '$1\n    val rewrittenIntent = shareInDeeplink(intent)\n' +
        '    if (rewrittenIntent !== intent) {\n' +
        '      setIntent(rewrittenIntent)\n' +
        '      super.onNewIntent(rewrittenIntent)\n' +
        '      return\n' +
        '    }',
    );
  }

  // 3) default back → moveTaskToBack (never finish; the queue must live).
  //    The Expo template's own override FINISHES the activity on Android
  //    12+ — REPLACE it with the unconditional moveTaskToBack; when no
  //    override exists (older templates) add ours.
  if (/override fun invokeDefaultOnBackPressed\(\)\s*\{/.test(out)) {
    out = out.replace(
      / {2}override fun invokeDefaultOnBackPressed\(\)\s*\{[\s\S]*?\n {2}\}/,
      ON_DEFAULT_BACK.trimEnd(),
    );
  } else {
    out = out.replace(
      /(class MainActivity[^{]*\{)/,
      '$1\n' + ON_DEFAULT_BACK,
    );
  }

  // 4) helper methods — before the class's closing brace (last '}').
  const idx = out.lastIndexOf('}');
  out = out.slice(0, idx) + HELPERS + '}\n';
  return out;
}

/** Appends the share-sheet intent filters to the main activity (idempotent,
 *  keyed by the action name so repeated prebuilds never duplicate them). */
function ensureSendFilters(manifest) {
  const app = Array.isArray(manifest.manifest.application)
    ? manifest.manifest.application[0]
    : manifest.manifest.application;
  if (!app) {
    return manifest;
  }
  const activities = Array.isArray(app.activity) ? app.activity : app.activity ? [app.activity] : [];
  const main = activities.find((a) => String(a?.$?.['android:name'] ?? '').endsWith('.MainActivity'));
  if (!main) {
    return manifest;
  }
  // v5.3.3 — the activity theme is deliberately NOT modified: the splash
  //    plugin's Theme.App.SplashScreen stays (see the file header and the
  //    step-0 comment in injectShareIntent).
  const filters = Array.isArray(main['intent-filter']) ? main['intent-filter'] : [];
  const has = (action) =>
    filters.some((f) => (f?.action ?? []).some((a) => a?.$?.['android:name'] === action));
  for (const action of ['android.intent.action.SEND', 'android.intent.action.SEND_MULTIPLE']) {
    if (!has(action)) {
      filters.push({
        action: [{ $: { 'android:name': action } }],
        category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
        data: [{ $: { 'android:mimeType': 'text/plain' } }],
      });
    }
  }
  main['intent-filter'] = filters;
  return manifest;
}

function withShareIntent(config) {
  const pkg = config.android?.package;
  if (!pkg) {
    throw new Error('[share-intent] android.package is required in app.json');
  }

  // 1) values/styles.xml — pin the AppTheme window background to the app's
  //    dark color (#050208) via the styles base mod: the share-in page
  //    paints a transparent root while the pill session is live, and the
  //    pre-React frame must not flash the default AppCompat surface either.
  //    (Base mod, not a dangerous file write — see the note above the
  //    DARK_WINDOW_BACKGROUND constant.)
  config = withAndroidStyles(config, (cfg) => {
    const styles = cfg.modResults?.resources?.style;
    if (!Array.isArray(styles)) {
      return cfg;
    }
    const appTheme = styles.find((s) => s?.$?.name === 'AppTheme');
    if (!appTheme) {
      // Template drift: no AppTheme to pin. Leave the template as
      // generated (the app still works, just a lighter frame behind the
      // share-in page).
      return cfg;
    }
    const items = Array.isArray(appTheme.item) ? appTheme.item : (appTheme.item = []);
    const existing = items.find((i) => i?.$?.name === 'android:windowBackground');
    if (existing) {
      existing._ = DARK_WINDOW_BACKGROUND;
    } else {
      items.push({ $: { name: 'android:windowBackground' }, _: DARK_WINDOW_BACKGROUND });
    }
    return cfg;
  });
  // 2) AndroidManifest — the share-sheet intent filters (ACTION_SEND /
  //    ACTION_SEND_MULTIPLE for plain text) on MainActivity. The activity
  //    theme is NOT touched (v5.3.3). Added here (not via app.json
  //    intentFilters) so everything share-related lives in ONE place.
  config = withAndroidManifest(config, (cfg) => {
    cfg.modResults = ensureSendFilters(cfg.modResults);
    return cfg;
  });
  // 3) MainActivity — the ACTION_SEND → deep-link rewrite and the back
  //    behavior (no theme switching, no relaunches).
  return withMainActivity(config, (cfg) => {
    if (cfg.modResults.language !== 'kt') {
      throw new Error('[share-intent] MainActivity.kt (Kotlin) is required');
    }
    cfg.modResults.contents = injectShareIntent(cfg.modResults.contents);
    return cfg;
  });
}

module.exports = withShareIntent;
