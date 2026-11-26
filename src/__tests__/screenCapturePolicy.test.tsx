import { Text } from 'react-native';
import { render, waitFor } from '@testing-library/react-native';
import * as ScreenCapture from 'expo-screen-capture';
import { useScreenCapturePolicy } from '../ui/useScreenCapturePolicy';
import { useSettingsStore } from '../state/settingsStore';
import { useFacadeStore } from '../state/facadeStore';

/**
 * Regression: capture was impossible with the setting OFF whenever the
 * disguise feature was enabled, because the root layout also forced
 * FLAG_SECURE for "facade enabled and not covering". The setting alone
 * must decide now.
 */

const prevent = jest.mocked(ScreenCapture.preventScreenCaptureAsync);
const allow = jest.mocked(ScreenCapture.allowScreenCaptureAsync);

function Probe() {
  useScreenCapturePolicy();
  return <Text>probe</Text>;
}

beforeEach(() => {
  prevent.mockClear();
  allow.mockClear();
  useFacadeStore.setState({ enabled: true, active: false, kind: 'calculator', revealLock: false });
});

describe('screen capture policy', () => {
  it('allows capture when the setting is off, even with the disguise on and the real app showing', async () => {
    useSettingsStore.setState({ blockScreenshots: false } as never);
    render(<Probe />);
    await waitFor(() => expect(allow).toHaveBeenCalledTimes(1));
    expect(prevent).not.toHaveBeenCalled();
  });

  it('blocks capture when the setting is on', async () => {
    useSettingsStore.setState({ blockScreenshots: true } as never);
    render(<Probe />);
    await waitFor(() => expect(prevent).toHaveBeenCalledTimes(1));
    expect(allow).not.toHaveBeenCalled();
  });

  it('follows the toggle while the disguise state stays put', async () => {
    useSettingsStore.setState({ blockScreenshots: true } as never);
    render(<Probe />);
    await waitFor(() => expect(prevent).toHaveBeenCalledTimes(1));

    useSettingsStore.setState({ blockScreenshots: false } as never);
    await waitFor(() => expect(allow).toHaveBeenCalledTimes(1));

    // The fake app covering the screen changes nothing either.
    useFacadeStore.setState({ active: true });
    useSettingsStore.setState({ blockScreenshots: true } as never);
    await waitFor(() => expect(prevent).toHaveBeenCalledTimes(2));
    expect(allow).toHaveBeenCalledTimes(1);
  });
});
