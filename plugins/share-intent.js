const { withAndroidManifest, withMainActivity } = require('expo/config-plugins');

/**
 * MyReels share-in (v5.1) — makes the app a target of the Android share
 * sheet for plain text (the ACTION_SEND / ACTION_SEND_MULTIPLE intent
 * filters themselves are added below). This plugin rewrites the shared
 * text into a myreels://share-in?text=… deep link so the JS layer receives
 * it through the standard Linking pipeline — no native module, no extra
 * JS dependency:
 *
 *  - COLD START (onCreate): the activity intent is REPLACED (setIntent)
 *    before React reads the initial URL, so the deep link arrives as the
 *    app's initial URL.
 *  - WARM START (onNewIntent, v5.1.1): the rewritten ACTION_VIEW intent is
 *    handed DIRECTLY to super.onNewIntent() — React's deep-link pipeline
 *    emits the Linking 'url' event immediately. No startActivity() hop, so
 *    no dependence on background-activity-launch rules or task z-order;
 *    the app is already foregrounded by the share sheet itself.
 *
 * The deep link opens the full-screen share page (src/app/share-in.tsx)
 * and feeds src/state/shareInStore.ts through the root layout listener.
 */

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
 * The v5.1.1 onNewIntent override: translates an incoming share into the
 * deep link and hands it to React's pipeline DIRECTLY (no startActivity).
 */
const ON_NEW_INTENT = `
  // v5.1.1 — share-in warm start: rewrite ACTION_SEND into the share-in deep
  // link and hand it to React's deep-link pipeline ourselves. Delivering it
  // via super.onNewIntent() guarantees the Linking 'url' event fires even if
  // a background-activity-launch rule would have swallowed a startActivity().
  override fun onNewIntent(intent: android.content.Intent) {
    val rewritten = shareInDeeplink(intent)
    if (rewritten !== intent) {
      setIntent(rewritten)
      super.onNewIntent(rewritten)
    } else {
      super.onNewIntent(intent)
    }
  }
`;

function injectShareIntent(src) {
  if (src.includes('shareInDeeplink')) {
    return src; // already patched (idempotent across prebuild runs)
  }
  let out = src;
  // 1) onCreate — forward right after super.onCreate(...). If the template
  //    ever drops its onCreate, add a full override instead.
  const onCreateRe = /(override fun onCreate\([^)]*\)\s*\{[\s\S]*?super\.onCreate\([^)]*\))/;
  if (onCreateRe.test(out)) {
    out = out.replace(onCreateRe, '$1\n    forwardColdShare(intent)');
  } else {
    out = out.replace(
      /(class MainActivity[^{]*\{)/,
      '$1\n\n  override fun onCreate(savedInstanceState: android.os.Bundle?) {\n    super.onCreate(savedInstanceState)\n    forwardColdShare(intent)\n  }',
    );
  }

  // 2) onNewIntent — the template has none; add ours (v5.1.1 shape: deliver
  //    the rewritten deep link straight to super — see ON_NEW_INTENT).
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

  // 3) helper methods — before the class's closing brace (last '}' of the file).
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
  // 1) AndroidManifest — the share-sheet intent filters (ACTION_SEND /
  // ACTION_SEND_MULTIPLE for plain text). Added here (not via app.json
  // intentFilters) so everything share-related lives in ONE place.
  config = withAndroidManifest(config, (cfg) => {
    cfg.modResults = ensureSendFilters(cfg.modResults);
    return cfg;
  });
  // 2) MainActivity — the ACTION_SEND → deep-link rewrite.
  return withMainActivity(config, (cfg) => {
    if (cfg.modResults.language !== 'kt') {
      throw new Error('[myreels/share-intent] MainActivity.kt (Kotlin) is required');
    }
    cfg.modResults.contents = injectShareIntent(cfg.modResults.contents);
    return cfg;
  });
}

module.exports = withShareIntent;
