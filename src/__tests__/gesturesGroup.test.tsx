import { fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { GesturesGroup } from '../features/settings/groups/GesturesGroup';
import { useSettingsStore } from '../state/settingsStore';
import { strings } from '../ui/strings.ar';

/**
 * S-08 acceptance pack — the gestures screen's bare reference rows:
 *
 * The edge-gesture SWITCH and the four gesture reference rows used to sit
 * in ONE card; the four bare two-word titles («نقر مزدوج»…) with no
 * description read like broken settings whose controls were missing. The
 * switch now owns its «الإيماءات» card, and the reference rows live under
 * a «دليل الإيماءات» card where each carries its function as a live-value
 * badge («إعجاب بالفيديو», «تسريع 2x مؤقتًا», «تقديم وترجيع», «تكبير وملء
 * الشاشة»).
 */

jest.mock('../ui/Icon', () => ({ Icon: () => null }));
jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fakeDb: true })),
}));

const findSwitches = (screen: RenderResult) =>
  screen.root!.queryAll((node) => node.type === 'RCTSwitch');

describe('GesturesGroup — split switch + explained cheatsheet (S-08)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSettingsStore.setState({
      hydrated: true,
      edgeGesturesEnabled: true,
    });
  });

  it('renders the guide card only — the edge-gesture card is gone', async () => {
    const screen = await render(<GesturesGroup />);
    expect(screen.getByText(strings.gesturesGuideSection)).toBeTruthy();
    expect(screen.queryByText(strings.gesturesSection)).toBeNull();
    expect(findSwitches(screen)).toHaveLength(0);
  });

  it('each of the four gesture rows explains what it DOES in the player', async () => {
    const screen = await render(<GesturesGroup />);
    expect(screen.getByText(strings.gestureDoubleTapTitle)).toBeTruthy();
    expect(screen.getByText(strings.gestureDoubleTapDesc)).toBeTruthy();
    expect(screen.getByText(strings.gestureHoldTitle)).toBeTruthy();
    expect(screen.getByText(strings.gestureHoldDesc)).toBeTruthy();
    expect(screen.getByText(strings.gestureSeekTitle)).toBeTruthy();
    expect(screen.getByText(strings.gestureSeekDesc)).toBeTruthy();
    expect(screen.getByText(strings.gesturePinchTitle)).toBeTruthy();
    expect(screen.getByText(strings.gesturePinchDesc)).toBeTruthy();
  });
});
