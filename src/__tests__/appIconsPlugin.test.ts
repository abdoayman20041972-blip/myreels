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
});
