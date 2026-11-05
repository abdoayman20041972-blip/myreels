const { withAndroidManifest, withDangerousMod, withMainActivity } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

/**
 * MyReels share-in (v5.3.1) — makes the app a share-sheet target for plain
 * text AND runs the share flow over the app the user shared from:
 *
 *  ── what the user sees ────────────────────────────────────────────────
 *  Share a reel in ANY app (Instagram, Chrome, TikTok…) → pick «My Reels» →
 *  the sharing app STAYS on screen (our window is transparent) with one
 *  floating download pill over it → press تنزيل → the pill fades, the task
 *  moves BEHIND the sharing app and the queue keeps downloading;
 *  success/failure arrives as a notification.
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
 *  3. ALWAYS-TRANSPARENT WINDOW (v5.3.1): MainActivity wears the
 *     MyReels.ShareOverlay theme (injected into styles.xml, applied through
 *     the manifest) for its WHOLE life. There is NO theme switching and NO
 *     activity relaunch — the old relaunchWith()/shareThemeActive design
 *     raced on real devices and left the app opaque. What paints the screen
 *     is React: src/app/_layout.tsx draws an opaque #000 root View in
 *     normal use and a transparent one while the share pill is showing.
 *  4. BACK NEVER KILLS THE QUEUE: the default back action
 *     (invokeDefaultOnBackPressed — reached by hardware-back and by
 *     BackHandler.exitApp() from JS) calls moveTaskToBack() instead of
 *     finish(), so the process stays alive behind the sharing app and the
 *     download queue keeps running until its notification fires.
 *
 * The deep link opens the floating pill (src/app/share-in.tsx) and feeds
 * src/state/shareInStore.ts through the root layout listener.
 */

/**
 * The translucent overlay style appended to res/values/styles.xml. Parent
 * "AppTheme" (the expo prebuild app theme) keeps every other window
 * attribute identical to a normal launch; only the background becomes
 * transparent. A translucent window automatically gets the soft fade-in
 * animation (Animation.Translucent) instead of the app zoom.
 */
function overlayStyleXml(parent) {
  return (
    `  <!-- v5.3 (plugins/share-intent.js) — translucent window for share\n` +
    `       launches: the sharing app stays visible behind the download pill. -->\n` +
    `  <style name="MyReels.ShareOverlay" parent="${parent}">\n` +
    `    <item name="android:windowIsTranslucent">true</item>\n` +
    `    <item name="android:windowBackground">@android:color/transparent</item>\n` +
    `    <item name="android:backgroundDimEnabled">false</item>\n` +
    `  </style>\n`
  );
}

/** Appends the overlay style to styles.xml (idempotent by style name) and
 *  makes the splash hand-off land on it: expo-splash-screen's theme names an
 *  opaque postSplashScreenTheme (AppTheme) that would replace the overlay
 *  theme the moment the splash is installed. */
function ensureOverlayStyle(projectRoot) {
  const file = path.join(projectRoot, 'app/src/main/res/values/styles.xml');
  let xml = fs.readFileSync(file, 'utf8');
  // The expo template names the app theme "AppTheme"; if a template ever
  // renames it, fall back to the AppCompat NoActionBar parent RN requires.
  const parent = /style\s+name="AppTheme"/.test(xml) ? 'AppTheme' : 'Theme.AppCompat.DayNight.NoActionBar';
  if (!xml.includes('MyReels.ShareOverlay')) {
    xml = xml.replace(/<\/resources>/, `${overlayStyleXml(parent)}</resources>`);
  }
  // No-op when the template has no postSplashScreenTheme item.
  xml = xml.replace(
    /(<item\s+name="postSplashScreenTheme">)@style\/AppTheme(<\/item>)/g,
    '$1@style/MyReels.ShareOverlay$2',
  );
  fs.writeFileSync(file, xml);
}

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

function injectShareIntent(src, rStyle) {
  if (src.includes('shareInDeeplink')) {
    return src; // already patched (idempotent across prebuild runs)
  }
  let out = src;
  // 0) The Expo template calls setTheme(R.style.AppTheme) at the top of
  //    onCreate. The window is already translucent (manifest theme), but
  //    that call would re-apply AppTheme's OPAQUE windowBackground while the
  //    decor is inflated — so point it at the overlay theme instead.
  out = out.replace(/setTheme\(\s*(?:[\w.]+\.)?R\.style\.AppTheme\s*\)\s*;?/g, `setTheme(${rStyle})`);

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
  // v5.3.1 — the always-transparent window theme, fixed at activity creation
  // (it replaces the splash theme the template points MainActivity at).
  main.$['android:theme'] = '@style/MyReels.ShareOverlay';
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
  const rStyle = `${pkg}.R.style.MyReels_ShareOverlay`;

  // 1) styles.xml — the translucent overlay theme.
  config = withDangerousMod(config, [
    'android',
    (cfg) => {
      ensureOverlayStyle(cfg.modRequest.platformProjectRoot);
      return cfg;
    },
  ]);
  // 2) AndroidManifest — the share-sheet intent filters (ACTION_SEND /
  //    ACTION_SEND_MULTIPLE for plain text) and the overlay theme on
  //    MainActivity. Added here (not via app.json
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
    cfg.modResults.contents = injectShareIntent(cfg.modResults.contents, rStyle);
    return cfg;
  });
}

module.exports = withShareIntent;
