import { fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { SettingRow } from '../features/settings/SettingRow';
import { strings } from '../ui/strings.ar';

/**
 * S-03 + S-04 acceptance pack — the shared settings row:
 *
 * S-03: the label used to be clamped to ONE line, so essential Arabic
 *       titles truncated mid-word on 360dp screens across four settings
 *       pages («إظهار المجلد الخفي في الم....» …). It wraps to TWO lines
 *       now.
 *
 * S-04: (a) the Switch's OFF thumb was white-on-#55555B — nearly
 *       invisible next to the violet ON state under RTL; the OFF thumb is
 *       light gray on a darkened track now. (b) The row's wrapper View
 *       grouped every child into ONE accessible node, so TalkBack could
 *       neither focus the Switch nor read its state — only `info` rows
 *       stay grouped; a switch row's Switch carries its own label and
 *       checked state.
 */

jest.mock('../ui/Icon', () => ({ Icon: () => null }));
jest.mock('../ui/useAccent', () => ({
  useAccent: () => '#FF3B5C',
  withAlpha: (_hex: string, a: number) => `rgba(255,59,92,${a})`,
}));
jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fakeDb: true })),
}));

/** RNT v14 slim TestInstance: host components expose their native names
 * (Switch → RCTSwitch) — one tiny helper for the shape we need. */
const findSwitches = (screen: RenderResult) =>
  screen.root!.queryAll((node) => node.type === 'RCTSwitch');

describe('SettingRow label wrapping (S-03)', () => {
  it('allows the label TWO lines (long Arabic titles must not truncate mid-word)', async () => {
    const screen = await render(
      <SettingRow icon="pricetags" label={strings.searchHashtagsSetting} />,
    );
    expect(screen.getByText(strings.searchHashtagsSetting).props.numberOfLines).toBe(2);
  });

  it('still clamps the hint-free live-value badge to one line', async () => {
    const screen = await render(
      <SettingRow
        icon="speedometer"
        label={strings.defaultSpeedSetting}
        valueText="1x"
      />,
    );
    expect(screen.getByText('1x').props.numberOfLines).toBe(1);
  });
});

describe('SettingRow switch visibility + accessibility (S-04)', () => {
  it('ON: the Switch owns its label, reports checked, white thumb on the ink track', async () => {
    const onValueChange = jest.fn();
    const screen = await render(
      <SettingRow
        icon="volume-medium"
        label={strings.muteSetting}
        variant="switch"
        value
        onValueChange={onValueChange}
      />,
    );
    const sw = findSwitches(screen)[0];
    expect(sw).toBeTruthy();
    expect(sw.props.accessibilityLabel).toBe(strings.muteSetting);
    expect(sw.props.accessibilityState).toEqual({ checked: true });
    // RN maps our trackColor {false,true} onto the platform branch's props
    // (trackColorForFalse/True on Android, tintColor/onTintColor on iOS —
    // the test renderer runs the iOS branch). Whichever branch renders, the
    // colors must be OURS.
    expect(sw.props.trackColorForTrue ?? sw.props.onTintColor).toBe('#0B1B3A');
    expect(sw.props.trackColorForFalse ?? sw.props.tintColor).toBe('#E4E9F1');
    expect(sw.props.thumbTintColor).toBe('#FFFFFF');

    fireEvent(sw, 'valueChange', false);
    expect(onValueChange).toHaveBeenCalledWith(false);
  });

  it('OFF: gray thumb on the darkened track (readable beside the violet ON state)', async () => {
    const screen = await render(
      <SettingRow
        icon="pulse"
        label={strings.hapticsSetting}
        variant="switch"
        value={false}
      />,
    );
    const sw = findSwitches(screen)[0];
    expect(sw.props.accessibilityState).toEqual({ checked: false });
    expect(sw.props.thumbTintColor).toBe('#9AA4BA');
    expect(sw.props.trackColorForFalse ?? sw.props.tintColor).toBe('#E4E9F1');
  });

  it('does NOT group a switch row into one accessible node (TalkBack can operate the Switch)', async () => {
    const screen = await render(
      <SettingRow
        icon="pulse"
        label={strings.hapticsSetting}
        variant="switch"
        value={false}
        testID="switch-row-under-test"
      />,
    );
    const rowView = screen.getByTestId('switch-row-under-test');
    expect(rowView.props.accessible).toBe(false);
    expect(rowView.props.accessibilityLabel).toBeUndefined();
  });

  it('keeps grouping INFO rows (static statements) into one accessible node', async () => {
    const screen = await render(
      <SettingRow
        icon="information-circle-outline"
        label={strings.aboutOfflineTitle}
        variant="info"
        testID="info-row-under-test"
      />,
    );
    const rowView = screen.getByTestId('info-row-under-test');
    expect(rowView.props.accessible).toBe(true);
    expect(rowView.props.accessibilityLabel).toBe(strings.aboutOfflineTitle);
  });
});
