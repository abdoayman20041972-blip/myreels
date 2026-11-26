import { facadeKindForIcon, shouldEngageFacade } from '../domain/facadeLaunch';

describe('facade launch decision', () => {
  const base = { enabled: true, icon: 'calculator', lockEnabled: true, lockMethod: 'pin' };
  it('maps icons to facades', () => {
    expect(facadeKindForIcon('notes')).toBe('notes');
    expect(facadeKindForIcon('weather')).toBe('weather');
    expect(facadeKindForIcon('default')).toBeNull();
    expect(facadeKindForIcon(null)).toBeNull();
  });
  it('engages only with the setting on, a disguised icon and a configured lock', () => {
    expect(shouldEngageFacade(base)).toBe('calculator');
    expect(shouldEngageFacade({ ...base, enabled: false })).toBeNull();
    expect(shouldEngageFacade({ ...base, icon: 'default' })).toBeNull();
    expect(shouldEngageFacade({ ...base, lockEnabled: false })).toBeNull();
    expect(shouldEngageFacade({ ...base, lockMethod: null })).toBeNull();
  });
});
