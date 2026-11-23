import { Text } from 'react-native';
import { render } from '@testing-library/react-native';
import { Sheet } from '../ui/Sheet';

/**
 * v7.0.0 — the comment field did not raise the keyboard. Prime suspect: the
 * extra gesture-handler root wrapped around EVERY sheet's dialog window.
 * Only the pattern sheet needs one (PatternGrid's Pan), so the root is now
 * opt-in via `gestures`.
 *
 * v7.0.7 — the pattern sheet no longer asks for one either (PatternGrid
 * draws through the CLASSIC responder system; an RNGH root inside the
 * Dialog window is a coordinate wild card). The opt-in API itself stays
 * for future sheets that genuinely contain RNGH gestures.
 */
jest.mock('react-native-gesture-handler', () => {
  const { View } = jest.requireActual('react-native');
  return {
    GestureHandlerRootView: (props: object) => <View testID="gesture-root" {...props} />,
  };
});

jest.mock('../ui/ToastHost', () => ({ ToastHost: () => null }), { virtual: true });

describe('Sheet gesture root (v7.0.0)', () => {
  it('does NOT add a gesture root by default (text-input sheets)', async () => {
    const screen = await render(
      <Sheet visible onClose={() => undefined}>
        <Text>body</Text>
      </Sheet>,
    );
    expect(screen.getByText('body')).toBeTruthy();
    expect(screen.queryByTestId('gesture-root')).toBeNull();
  });

  it('adds one only when asked (opt-in API; unused since v7.0.7 — no sheet passes it)', async () => {
    const screen = await render(
      <Sheet visible onClose={() => undefined} gestures>
        <Text>body</Text>
      </Sheet>,
    );
    expect(screen.getByTestId('gesture-root')).toBeTruthy();
  });
});
