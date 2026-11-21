import { StyleSheet, Text } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import SettingsGroupScreen from '../app/settings/[group]';
import { strings } from '../ui/strings.ar';

/**
 * S-02 acceptance pack — the /settings/[group] route's two crash/strand bugs:
 *
 * 1. `group in GROUPS` walks Object.prototype, so /settings/toString,
 *    /settings/constructor and /settings/valueOf passed the check and the
 *    screen died at `entry.render()` (TypeError on the inherited function).
 *    The check is Object.hasOwn(GROUPS, rawGroup) now, and only a real
 *    single string counts (useLocalSearchParams may hand back string[]).
 * 2. The header's back key called router.back() unconditionally: opened via
 *    a deep link there is nothing to go back to, stranding the user. It now
 *    falls back to router.replace('/(tabs)/settings').
 *
 * The group BODIES are stubbed (each has its own coverage elsewhere) — this
 * file tests the ROUTE shell: param validation, redirect, header, back key,
 * and the shell ScrollView's bottom padding (S-06: the 78dp tab-bar term
 * is gone — the sub-page renders above the tab stack).
 */

const mockRouter = {
  push: jest.fn(),
  back: jest.fn(),
  replace: jest.fn(),
  canGoBack: jest.fn(() => true),
};

let mockParams: { group?: string | string[] } = {};

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => mockRouter,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('../ui/Icon', () => ({ Icon: () => null }));
jest.mock('../ui/IconChip', () => ({ IconChip: () => null }));

const mockGroupStub = (marker: string): React.JSX.Element => <Text>{marker}</Text>;

jest.mock('../features/settings/groups/PlaybackGroup', () => ({
  PlaybackGroup: () => mockGroupStub('group-stub-playback'),
}));
jest.mock('../features/settings/groups/AppearanceGroup', () => ({
  AppearanceGroup: () => mockGroupStub('group-stub-appearance'),
}));
jest.mock('../features/settings/groups/GesturesGroup', () => ({
  GesturesGroup: () => mockGroupStub('group-stub-gestures'),
}));
jest.mock('../features/settings/groups/PrivacyGroup', () => ({
  PrivacyGroup: () => mockGroupStub('group-stub-privacy'),
}));
jest.mock('../features/settings/groups/LibraryGroup', () => ({
  LibraryGroup: () => mockGroupStub('group-stub-library'),
}));
jest.mock('../features/settings/groups/DataGroup', () => ({
  DataGroup: () => mockGroupStub('group-stub-data'),
}));
jest.mock('../features/settings/groups/StatsGroup', () => ({
  StatsGroup: () => mockGroupStub('group-stub-stats'),
}));
jest.mock('../features/settings/groups/SearchGroup', () => ({
  SearchGroup: () => mockGroupStub('group-stub-search'),
}));
jest.mock('../features/settings/groups/AboutGroup', () => ({
  AboutGroup: () => mockGroupStub('group-stub-about'),
}));

const GROUP_TITLES: ReadonlyArray<[string, string]> = [
  ['playback', strings.playbackSection],
  ['stats', strings.watchStatsSection],
  ['appearance', strings.settingsAppearance],
  ['search', strings.searchSection],
  ['gestures', strings.gesturesSection],
  ['privacy', strings.privacySecurity],
  ['library', strings.librarySection],
  ['data', strings.dataSection],
  ['about', strings.aboutPageTitle],
];

describe('unknown / hostile group ids (S-02)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
  });

  it('redirects an unknown id back to the settings tab', async () => {
    mockParams = { group: 'unknown' };
    const screen = await render(<SettingsGroupScreen />);
    expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)/settings');
    expect(screen.queryByText(strings.playbackSection)).toBeNull();
  });

  it.each(['toString', 'constructor', 'valueOf', 'hasOwnProperty', '__proto__'])(
    'treats the INHERITED key %s as unknown — no TypeError, just the redirect',
    async (inheritedKey) => {
      mockParams = { group: inheritedKey };
      // Before the fix this render threw: GROUPS[group] resolved to an
      // Object.prototype member and entry.render() exploded.
      const screen = await render(<SettingsGroupScreen />);
      expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)/settings');
      expect(screen.toJSON()).not.toBeNull();
    },
  );

  it('takes only the FIRST element of a repeated (array) param', async () => {
    mockParams = { group: ['toString', 'playback'] };
    await render(<SettingsGroupScreen />);
    expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)/settings');

    jest.clearAllMocks();
    mockParams = { group: ['about', 'toString'] };
    const screen = await render(<SettingsGroupScreen />);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(screen.getByText('group-stub-about')).toBeTruthy();
  });

  it('treats a missing param as unknown', async () => {
    mockParams = {};
    await render(<SettingsGroupScreen />);
    expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)/settings');
  });
});

describe('valid group ids render their page (incl. about — S-01)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
  });

  it.each(GROUP_TITLES)('renders /settings/%s with its header title', async (id, title) => {
    mockParams = { group: id };
    const screen = await render(<SettingsGroupScreen />);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(screen.getByText(title)).toBeTruthy();
  });

  it('/settings/about renders the About page body (S-01)', async () => {
    mockParams = { group: 'about' };
    const screen = await render(<SettingsGroupScreen />);
    expect(screen.getByText('group-stub-about')).toBeTruthy();
    expect(screen.getByText(strings.aboutPageTitle)).toBeTruthy();
  });
});

describe('the shell ScrollView bottom padding (S-06)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = { group: 'gestures' };
  });

  it('clears 32dp + the safe inset — no more +78dp tab-bar term', async () => {
    const screen = await render(<SettingsGroupScreen />);
    const scrollers = screen.root!.queryAll((node) => node.type === 'RCTScrollView');
    expect(scrollers.length).toBe(1);
    const padding = StyleSheet.flatten(scrollers[0].props.contentContainerStyle)
      .paddingBottom as number;
    // insets.bottom is 0 in the mocked safe-area → exactly spacing.xxl (32).
    // The old value here was 32 + 78 = 110.
    expect(padding).toBe(32);
  });
});

describe('the header back key (S-02)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = { group: 'about' };
  });

  it('goes BACK when there is history', async () => {
    mockRouter.canGoBack.mockReturnValueOnce(true);
    const screen = await render(<SettingsGroupScreen />);
    fireEvent.press(screen.getByLabelText(strings.backToSettings));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('REPLACES with the settings tab when opened via deep link (nothing to pop)', async () => {
    mockRouter.canGoBack.mockReturnValueOnce(false);
    const screen = await render(<SettingsGroupScreen />);
    fireEvent.press(screen.getByLabelText(strings.backToSettings));
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)/settings');
  });
});
