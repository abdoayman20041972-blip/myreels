/**
 * 8.3.0 — withManageExternalStorage: declares «All files access»
 * (MANAGE_EXTERNAL_STORAGE) so the app may keep its encrypted media in ONE
 * neutral dot-folder on the shared volume instead of the app sandbox.
 *
 * Why a config plugin: this is a CNG/prebuild project — there is no android/
 * folder in git, and the manifest exists only inside a build. Adding the line
 * here means `expo prebuild` (and therefore every EAS build) produces it, and
 * a hand-edited AndroidManifest.xml can never drift from app.json.
 *
 * The permission is added idempotently: running the plugin twice (prebuild
 * --clean then a plain prebuild) must not leave two <uses-permission> rows.
 * `tools:ignore="ScopedStorage"` is the documented lint suppression: Play
 * policy restricts this permission to file managers and similar tools, so the
 * suppression keeps the lint from failing the build over a deliberate choice.
 *
 * Deliberately NOT added: `requestLegacyExternalStorage` — it is ignored on
 * Android 11+ (API 30+) and this app targets far newer.
 */
const { withAndroidManifest } = require('@expo/config-plugins');

const PERMISSION = 'android.permission.MANAGE_EXTERNAL_STORAGE';
const TOOLS_NS = 'http://schemas.android.com/tools';

/** Adds (once) the permission row and the tools namespace it references. */
function transformManifest(manifest) {
  const root = manifest?.manifest;
  if (!root) {
    return manifest;
  }
  root.$ = root.$ ?? {};
  if (!root.$['xmlns:tools']) {
    root.$['xmlns:tools'] = TOOLS_NS;
  }
  const permissions = root['uses-permission'] ?? [];
  const already = permissions.some((p) => p?.$?.['android:name'] === PERMISSION);
  if (!already) {
    permissions.push({
      $: {
        'android:name': PERMISSION,
        'tools:ignore': 'ScopedStorage',
      },
    });
  }
  root['uses-permission'] = permissions;
  return manifest;
}

const withManageExternalStorage = (config) =>
  withAndroidManifest(config, (cfg) => {
    cfg.modResults = transformManifest(cfg.modResults);
    return cfg;
  });

module.exports = withManageExternalStorage;
module.exports.PERMISSION = PERMISSION;
module.exports.TOOLS_NS = TOOLS_NS;
module.exports.transformManifest = transformManifest;
