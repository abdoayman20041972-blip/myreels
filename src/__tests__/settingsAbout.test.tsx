import { StyleSheet } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import SettingsTab from '../app/(tabs)/settings';
import { AboutGroup } from '../features/settings/groups/AboutGroup';
import { shareErrorLog } from '../ui/errorLog';
import { useUiStore } from '../state/uiStore';
import { strings } from '../ui/strings.ar';

/**
 * S-01 acceptance pack — the real «حول التطبيق» page:
 *
 * - the settings tab's «حول التطبيق» section now OPENS a page: pressing
 *   «عن My Reels» routes to /settings/about (the quick «إرسال سجل
 *   الأخطاء» row stays),
 * - the About page shows the app identity (name, description, version AND
 *   build number), the privacy promises (offline / no ads / local data)
 *   and the license & support rows,
 * - the share-log row tells the truth about WHY a share did not happen
 *   (S-11's three-way result).
 *
 * S-05 lives here too (same rendered screen): the hero's [R mark + «My
 * Reels»] group is ONE LTR row so the mark sits BEFORE the Latin name, and
 * the version chip moved OUT of that row onto its own centered line — the
 * mark centers on the name alone instead of on name+chip.
 */

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    back: jest.fn(),
    replace: jest.fn(),
    canGoBack: jest.fn(() => true),
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('expo-constants', () => ({
  // __esModule: the default import must read THIS object, not wrap it
  // (without the flag the interop fell back to «1.0.0» in the hero).
  __esModule: true,
  default: {
    expoConfig: { version: '7.0.0', android: { versionCode: 30 } },
  },
}));

jest.mock('expo-linear-gradient', () => ({
  LinearGradient: () => null,
}));

jest.mock('../ui/Icon', () => ({ Icon: () => null }));

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fakeDb: true })),
}));

jest.mock('../ui/errorLog', () => ({
  appendErrorLog: jest.fn(),
  waitForErrorLogWrites: jest.fn(async () => undefined),
  shareErrorLog: jest.fn(),
}));

describe('settings tab «حول التطبيق» section (S-01)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useUiStore.setState({ toast: null });
  });

  it('renders BOTH rows: «عن My Reels» and the quick error-log row', async () => {
    const screen = await render(<SettingsTab />);
    expect(screen.getByText(strings.aboutAppRow)).toBeTruthy();
    expect(screen.getByText(strings.sendErrorLog)).toBeTruthy();
  });

  it('does not repeat «حول التطبيق» as a heading above the single «عن التطبيق» row (v7.0.0)', async () => {
    const screen = await render(<SettingsTab />);
    expect(screen.queryByText('حول التطبيق')).toBeNull();
  });

  it('opens /settings/about when the About row is pressed', async () => {
    const screen = await render(<SettingsTab />);
    fireEvent.press(screen.getByText(strings.aboutAppRow));
    expect(mockPush).toHaveBeenCalledWith('/settings/about');
    expect(mockPush).toHaveBeenCalledTimes(1);
  });
});

describe('settings hero: name + version chip (S-05, 8.0.2 text only)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('keeps «My Reels» (text only, no mark) as ONE LTR centered row', async () => {
    const screen = await render(<SettingsTab />);
    const row = screen.getByTestId('hero-row');
    // LTR: the RTL page must not mirror the Latin name + mark group.
    expect(StyleSheet.flatten(row.props.style).direction).toBe('ltr');
    expect(StyleSheet.flatten(row.props.style).justifyContent).toBe('center');
    // 8.0.2: text only. No R mark any more: the row holds just the «My Reels» Text.
    const kids = row.children.filter((node) => typeof node !== 'string');
    expect(kids.length).toBe(1);
    expect(kids[0].type === 'Text').toBe(true);
    expect(
      kids[0].children.filter((node) => node === strings.appName).length,
    ).toBe(1);
  });

  it('moves the version chip OUT of the mark+name row, centered below it', async () => {
    const screen = await render(<SettingsTab />);
    const row = screen.getByTestId('hero-row');
    const chip = screen.getByTestId('hero-version-chip');
    // Sibling of the row (both under the hero wrap), NOT inside it — and
    // centered on its own axis.
    expect(chip.parent).toBe(row.parent);
    expect(chip).not.toBe(row);
    expect(row.queryAll((node) => node === chip).length).toBe(0);
    expect(StyleSheet.flatten(chip.props.style).alignSelf).toBe('center');
    // The chip still carries the version — once in the hero, once in the
    // About row's hint below (exactly two, no third).
    expect(screen.getAllByText(`${strings.versionLabel} 7.0.0`).length).toBe(2);
  });
});

describe('AboutGroup — /settings/about page body (S-01)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useUiStore.setState({ toast: null });
  });

  it('shows the app identity: name, description, version AND build number', async () => {
    const screen = await render(<AboutGroup />);
    expect(screen.getByText(strings.appName)).toBeTruthy();
    expect(screen.getByText(strings.aboutDescription)).toBeTruthy();
    expect(screen.getByText(`${strings.versionLabel} 7.0.0`)).toBeTruthy();
    expect(screen.getByText(`${strings.buildLabel} 30`)).toBeTruthy();
  });

  it('states the two privacy lines: offline and local data', async () => {
    const screen = await render(<AboutGroup />);
    expect(screen.getByText(strings.aboutOfflineTitle)).toBeTruthy();
    expect(screen.getByText(strings.aboutOfflineHint)).toBeTruthy();
    expect(screen.getByText(strings.aboutLocalTitle)).toBeTruthy();
    expect(screen.getByText(strings.aboutLocalHint)).toBeTruthy();
  });

  it('names the developer (Abdo Nawar)', async () => {
    const screen = await render(<AboutGroup />);
    expect(screen.getByText(strings.aboutDeveloperSection)).toBeTruthy();
    expect(screen.getByText('Abdo Nawar')).toBeTruthy();
  });

  it('has NO error-log row inside the About page (it lives in the settings tab only)', async () => {
    const screen = await render(<AboutGroup />);
    expect(screen.queryByText(strings.sendErrorLog)).toBeNull();
  });
});

describe('settings tab error-log row (S-11)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useUiStore.setState({ toast: null });
  });

  it('says «لا يوجد سجل» only for a truly empty log, and the failure toast for a failed share (S-11)', async () => {
    (shareErrorLog as jest.Mock).mockResolvedValueOnce('empty');
    const screen = await render(<SettingsTab />);
    fireEvent.press(screen.getByText(strings.sendErrorLog));
    await waitFor(() => {
      expect(useUiStore.getState().toast?.message).toBe(strings.errorLogEmptyToast);
    });
    expect(useUiStore.getState().toast?.message).not.toBe(strings.errorLogShareFailedToast);

    (shareErrorLog as jest.Mock).mockResolvedValueOnce('unavailable');
    fireEvent.press(screen.getByText(strings.sendErrorLog));
    await waitFor(() => {
      expect(useUiStore.getState().toast?.message).toBe(strings.errorLogShareFailedToast);
    });
  });

  it('stays silent (no toast) when the log shares successfully', async () => {
    (shareErrorLog as jest.Mock).mockResolvedValueOnce('shared');
    const screen = await render(<SettingsTab />);
    fireEvent.press(screen.getByText(strings.sendErrorLog));
    await waitFor(() => {
      expect(shareErrorLog).toHaveBeenCalledTimes(1);
    });
    expect(useUiStore.getState().toast).toBeNull();
  });
});

describe('settings hero colours (8.0.2, restored to the pre-7.0.13 look)', () => {
  it('uses the old violet, pink, amber gradient and white text on DARK glass chips', async () => {
    const { heroGradient, overlay } = require('../ui/theme') as typeof import('../ui/theme');
    expect([...heroGradient]).toEqual(['#8B5CF6', '#EC4899', '#F59E0B']);
    const screen = await render(<SettingsTab />);
    expect(StyleSheet.flatten(screen.getByText(strings.appName).props.style).color).toBe(overlay.white);
    const pill = screen.getByText(strings.vaultProtectedTitle);
    expect(StyleSheet.flatten(pill.props.style).color).toBe(overlay.white);
    expect(StyleSheet.flatten(pill.parent?.props.style).backgroundColor).toBe(overlay.dim);
  });

  it('pill sits further from the title and the version chip text fits its box', async () => {
    const screen = await render(<SettingsTab />);
    const pill = StyleSheet.flatten(screen.getByText(strings.vaultProtectedTitle).parent?.props.style);
    expect(pill.marginTop).toBeGreaterThanOrEqual(14);
    const chip = screen.getByTestId('hero-version-chip');
    const chipStyle = StyleSheet.flatten(chip.props.style);
    const text = chip.children.find((n) => typeof n !== 'string');
    const textStyle = StyleSheet.flatten(
      (text as unknown as { props: { style: object } }).props.style,
    ) as { includeFontPadding?: boolean; lineHeight?: number; fontSize?: number };
    expect(textStyle.includeFontPadding).toBe(false);
    expect(textStyle.lineHeight ?? 0).toBeGreaterThanOrEqual((textStyle.fontSize ?? 99) * 1.6);
    expect(chipStyle.paddingVertical).toBeGreaterThanOrEqual(6);
    expect(chipStyle.maxWidth).toBe('90%');
  });

  it('hero holds no Image at all (the R mark is gone) and chips cannot overflow', async () => {
    const screen = await render(<SettingsTab />);
    const hasImage = (n: unknown): boolean => {
      if (n == null || typeof n === 'string') return false;
      const node = n as { type?: string; children?: unknown[] | null };
      if (node.type === 'Image') return true;
      return (node.children ?? []).some(hasImage);
    };
    const hero = screen.getByTestId('hero-row').parent;
    expect(hero).toBeTruthy();
    expect(hasImage(screen.toJSON())).toBe(false);
    for (const label of [strings.vaultProtectedTitle]) {
      const t = screen.getByText(label);
      expect(t.props.numberOfLines).toBe(1);
      expect(t.props.adjustsFontSizeToFit).toBe(true);
      expect(t.props.minimumFontScale).toBe(0.7);
    }
    const chip = screen.getByTestId('hero-version-chip');
    const vt = chip.children.find((n) => typeof n !== 'string') as unknown as { props: Record<string, unknown> };
    expect(vt.props.numberOfLines).toBe(1);
    expect(vt.props.adjustsFontSizeToFit).toBe(true);
    expect(vt.props.minimumFontScale).toBe(0.7);
  });
});
