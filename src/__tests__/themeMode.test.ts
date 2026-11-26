import { parseThemeMode, resolveScheme } from '../domain/themeMode';

describe('theme mode', () => {
  it('defaults to light for anything unknown', () => {
    expect(parseThemeMode(null)).toBe('light');
    expect(parseThemeMode('purple')).toBe('light');
    expect(parseThemeMode('dark\n')).toBe('dark');
    expect(parseThemeMode('system')).toBe('system');
  });
  it('explicit choices ignore the phone; system follows it', () => {
    expect(resolveScheme('light', 'dark')).toBe('light');
    expect(resolveScheme('dark', 'light')).toBe('dark');
    expect(resolveScheme('system', 'dark')).toBe('dark');
    expect(resolveScheme('system', 'light')).toBe('light');
    expect(resolveScheme('system', null)).toBe('light');
  });
});
