/**
 * Prompt 8 — withAppIcons: lets the app appear on the home screen as a
 * calculator, a notes app or a weather app (icon + name only).
 *
 * How (the standard Android way): the launcher intent-filter moves from
 * MainActivity to an <activity-alias> ("IconDefault", enabled). Three more
 * aliases (calculator / notes / weather) point at the SAME MainActivity, are
 * disabled by default and carry their own icon + label. The local native
 * module (modules/my-app-icon) enables exactly one alias at runtime
 * (PackageManager.setComponentEnabledSetting, DONT_KILL_APP). Only the
 * launcher entry changes: the process, the data, the settings and the
 * signing are untouched.
 *
 * Base identity (8.1): the <application> label and icon (app.json: name
 * "Weather" + the weather icon) are what Settings > Apps, app info and the
 * uninstall dialog read, and they cannot change at runtime, so they are the
 * disguise. The REAL identity lives only in the "IconDefault" alias: the
 * literal label "My Reels" and the real icon (ic_alias_real*). Alias class
 * names never change, and exactly one alias is enabled by default, so an
 * update over an existing install keeps whichever alias the user had.
 *
 * Honest limits: a launcher may take a few seconds (or a home-screen
 * restart) to refresh the icon; it needs a NEW build (an OTA update cannot
 * change the manifest); Settings shows "Weather" even with the disguise off.
 */
const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod } = require('@expo/config-plugins');

const ICONS = [
  { key: 'calculator', alias: 'IconCalculator', label: 'الآلة الحاسبة' },
  { key: 'notes', alias: 'IconNotes', label: 'الملاحظات' },
  { key: 'weather', alias: 'IconWeather', label: 'Weather' },
];

/** Launcher label of the real entry (the base application label is the disguise). */
const REAL_LABEL = 'My Reels';
/** Icon asset sets copied into res/: the three disguises plus the real icon. */
const ICON_ASSET_KEYS = [...ICONS.map((i) => i.key), 'real'];

function isLauncher(filter) {
  return (filter.category ?? []).some(
    (c) => c.$['android:name'] === 'android.intent.category.LAUNCHER',
  );
}

function launcherFilter() {
  return {
    action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
    category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }],
  };
}

function alias(pkg, name, enabled, icon, roundIcon, label) {
  return {
    $: {
      'android:name': `${pkg}.${name}`,
      'android:targetActivity': '.MainActivity',
      'android:enabled': enabled ? 'true' : 'false',
      'android:exported': 'true',
      'android:icon': icon,
      'android:roundIcon': roundIcon,
      'android:label': label,
    },
    'intent-filter': [launcherFilter()],
  };
}

function transformManifest(manifest, pkg) {
  const app = manifest.manifest.application?.[0];
  if (!pkg || !app) {
    return manifest;
  }
  const main = (app.activity ?? []).find((a) => a.$['android:name'] === '.MainActivity');
  if (!main) {
    throw new Error('withAppIcons: MainActivity not found');
  }
  main['intent-filter'] = (main['intent-filter'] ?? []).filter((f) => !isLauncher(f));
  app['activity-alias'] = (app['activity-alias'] ?? []).filter(
    (a) => !String(a.$['android:name']).startsWith(`${pkg}.Icon`),
  );
  app['activity-alias'].push(
    alias(
      pkg,
      'IconDefault',
      true,
      '@mipmap/ic_alias_real',
      '@mipmap/ic_alias_real',
      REAL_LABEL,
    ),
    ...ICONS.map((i) =>
      alias(pkg, i.alias, false, `@mipmap/ic_alias_${i.key}`, `@mipmap/ic_alias_${i.key}`, i.label),
    ),
  );
  return manifest;
}

const withManifest = (config) =>
  withAndroidManifest(config, (cfg) => {
    cfg.modResults = transformManifest(cfg.modResults, cfg.android?.package);
    return cfg;
  });

const withResources = (config) =>
  withDangerousMod(config, [
    'android',
    (cfg) => {
      const src = path.join(cfg.modRequest.projectRoot, 'assets', 'app-icons');
      const res = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res');
      const copy = (from, dirName, to) => {
        const dir = path.join(res, dirName);
        fs.mkdirSync(dir, { recursive: true });
        fs.copyFileSync(path.join(src, from), path.join(dir, to));
      };
      for (const key of ICON_ASSET_KEYS) {
        copy(`ic_alias_${key}.png`, 'mipmap-xxxhdpi', `ic_alias_${key}.png`);
        copy(`ic_alias_${key}_foreground.png`, 'drawable-xxxhdpi', `ic_alias_${key}_fg.png`);
        copy(`ic_alias_${key}_background.png`, 'drawable-xxxhdpi', `ic_alias_${key}_bg.png`);
        copy(`ic_alias_${key}_monochrome.png`, 'drawable-xxxhdpi', `ic_alias_${key}_mono.png`);
        const any = path.join(res, 'mipmap-anydpi-v26');
        fs.mkdirSync(any, { recursive: true });
        fs.writeFileSync(
          path.join(any, `ic_alias_${key}.xml`),
          `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n  <background android:drawable="@drawable/ic_alias_${key}_bg"/>\n  <foreground android:drawable="@drawable/ic_alias_${key}_fg"/>\n  <monochrome android:drawable="@drawable/ic_alias_${key}_mono"/>\n</adaptive-icon>\n`,
        );
      }
      return cfg;
    },
  ]);

module.exports = (config) => withResources(withManifest(config));
module.exports.ICONS = ICONS;
module.exports.REAL_LABEL = REAL_LABEL;
module.exports.ICON_ASSET_KEYS = ICON_ASSET_KEYS;
module.exports.transformManifest = transformManifest;
