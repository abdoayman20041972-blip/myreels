import * as fs from 'fs';
import * as path from 'path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const plugin = require('../../plugins/withAppIcons');

const fresh = () => ({
  manifest: {
    application: [
      {
        activity: [
          {
            $: { 'android:name': '.MainActivity' },
            'intent-filter': [
              {
                action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
                category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }],
              },
              {
                action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
                data: [{ $: { 'android:scheme': 'myreels' } }],
              },
            ],
          },
        ],
      },
    ],
  },
});

describe('withAppIcons manifest transform', () => {
  it('moves the launcher to IconDefault and adds 3 disabled aliases', () => {
    const m = plugin.transformManifest(fresh(), 'com.abdo.myreels');
    const app = m.manifest.application[0];
    const main = app.activity[0];
    expect(main['intent-filter']).toHaveLength(1); // deep link kept, launcher gone
    const aliases = app['activity-alias'];
    expect(aliases.map((a: any) => a.$['android:name'])).toEqual([
      'com.abdo.myreels.IconDefault',
      'com.abdo.myreels.IconCalculator',
      'com.abdo.myreels.IconNotes',
      'com.abdo.myreels.IconWeather',
    ]);
    expect(aliases.map((a: any) => a.$['android:enabled'])).toEqual([
      'true',
      'false',
      'false',
      'false',
    ]);
    for (const a of aliases) {
      expect(a.$['android:targetActivity']).toBe('.MainActivity');
      expect(a.$['android:exported']).toBe('true');
    }
  });

  it('is idempotent (running twice does not duplicate aliases)', () => {
    const once = plugin.transformManifest(fresh(), 'com.abdo.myreels');
    const twice = plugin.transformManifest(once, 'com.abdo.myreels');
    expect(twice.manifest.application[0]['activity-alias']).toHaveLength(4);
  });

  it('exactly one launcher alias is enabled by default and MainActivity has no launcher filter', () => {
    const m = plugin.transformManifest(fresh(), 'com.abdo.myreels');
    const app = m.manifest.application[0];
    const isLauncher = (f: any) =>
      (f.category ?? []).some((c: any) => c.$['android:name'] === 'android.intent.category.LAUNCHER');
    expect((app.activity[0]['intent-filter'] ?? []).some(isLauncher)).toBe(false);
    const aliases = app['activity-alias'];
    for (const a of aliases) {
      expect((a['intent-filter'] ?? []).some(isLauncher)).toBe(true);
    }
    const enabled = aliases.filter((a: any) => a.$['android:enabled'] === 'true');
    expect(enabled).toHaveLength(1);
    expect(enabled[0].$['android:name']).toBe('com.abdo.myreels.IconDefault');
  });

  it('the real entry carries the literal label and the real icon; disguises keep theirs', () => {
    const m = plugin.transformManifest(fresh(), 'com.abdo.myreels');
    const [def, ...rest] = m.manifest.application[0]['activity-alias'];
    expect(def.$['android:label']).toBe('My Reels');
    expect(def.$['android:icon']).toBe('@mipmap/ic_alias_real');
    expect(def.$['android:roundIcon']).toBe('@mipmap/ic_alias_real');
    expect(rest.map((a: any) => a.$['android:icon'])).toEqual([
      '@mipmap/ic_alias_calculator',
      '@mipmap/ic_alias_notes',
      '@mipmap/ic_alias_weather',
    ]);
    for (const a of rest) {
      expect(a.$['android:label']).not.toBe('My Reels');
    }
  });

  it('the Weather launcher label is the English app label, the same as Settings shows', () => {
    const cfg = JSON.parse(
      fs.readFileSync(path.join(__dirname, '..', '..', 'app.json'), 'utf8'),
    ).expo;
    const m = plugin.transformManifest(fresh(), 'com.abdo.myreels');
    const w = m.manifest.application[0]['activity-alias'].find(
      (a: any) => a.$['android:name'] === 'com.abdo.myreels.IconWeather',
    );
    expect(w.$['android:label']).toBe('Weather');
    expect(w.$['android:label']).toBe(cfg.name);
  });

  it('every icon asset set the plugin copies exists on disk', () => {
    expect(plugin.ICON_ASSET_KEYS).toEqual(['calculator', 'notes', 'weather', 'real']);
    const dir = path.join(__dirname, '..', '..', 'assets', 'app-icons');
    for (const key of plugin.ICON_ASSET_KEYS) {
      for (const suffix of ['', '_foreground', '_background', '_monochrome']) {
        expect(fs.existsSync(path.join(dir, `ic_alias_${key}${suffix}.png`))).toBe(true);
      }
    }
  });
});

describe('base application identity (app.json)', () => {
  const root = path.join(__dirname, '..', '..');
  const cfg = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo;

  it('the application label is Weather and the base icon is the weather one', () => {
    expect(cfg.name).toBe('Weather');
    expect(cfg.icon).toBe('./assets/app-icons/ic_alias_weather.png');
    const ai = cfg.android.adaptiveIcon;
    for (const key of ['foregroundImage', 'backgroundImage', 'monochromeImage']) {
      expect(ai[key]).toMatch(/ic_alias_weather/);
      expect(fs.existsSync(path.join(root, ai[key]))).toBe(true);
    }
  });

  it('the package id, scheme and Android package never change', () => {
    expect(cfg.android.package).toBe('com.abdo.myreels');
    expect(cfg.scheme).toBe('myreels');
  });
});
