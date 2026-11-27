import { Text } from 'react-native';
import { render } from '@testing-library/react-native';
import { Sheet, KEYBOARD_PADDING } from '../ui/Sheet';

/**
 * v7.3.3 — keyboard lift contract. The lift is no longer measured in JS
 * (keyboardDidShow + re-measure timers moved the panel AFTER the keyboard
 * was up: "opens flush, then jumps" / "starts high"). Sheets that opt in
 * (keyboardLift) are wrapped in react-native-keyboard-controller's
 * KeyboardStickyView, which follows the native keyboard animation frame by
 * frame. Sheets that do not opt in are never wrapped.
 */

jest.mock('react-native-gesture-handler', () => {
  const { View } = jest.requireActual('react-native');
  return {
    GestureHandlerRootView: (props: object) => <View testID="gesture-root" {...props} />,
  };
});

const stickyProps: { offset?: { closed?: number; opened?: number } }[] = [];
jest.mock('react-native-keyboard-controller', () => {
  const { View } = jest.requireActual('react-native');
  return {
    KeyboardStickyView: (props: { children: React.ReactNode; offset?: object }) => {
      stickyProps.push(props as never);
      return <View testID="keyboard-sticky">{props.children}</View>;
    },
  };
});

describe('Sheet keyboard lift (keyboard-controller)', () => {
  beforeEach(() => {
    stickyProps.length = 0;
  });

  it('opt-in sheets ride the keyboard through KeyboardStickyView (Modal)', async () => {
    const screen = await render(
      <Sheet visible onClose={() => {}} keyboardLift>
        <Text>field</Text>
      </Sheet>,
    );
    expect(screen.getByTestId('keyboard-sticky')).toBeTruthy();
    expect(screen.getByTestId('sheet-panel')).toBeTruthy();
    expect(screen.getByText('field')).toBeTruthy();
  });

  it('opt-in inline sheets (notes) use it too, without a Modal', async () => {
    const screen = await render(
      <Sheet visible onClose={() => {}} keyboardLift inline>
        <Text>notes</Text>
      </Sheet>,
    );
    expect(screen.getByTestId('keyboard-sticky')).toBeTruthy();
    expect(screen.getByText('notes')).toBeTruthy();
  });

  it('the content settles KEYBOARD_PADDING above the keyboard (offset = rest padding - KEYBOARD_PADDING)', async () => {
    await render(
      <Sheet visible onClose={() => {}} keyboardLift>
        <Text>x</Text>
      </Sheet>,
    );
    const opened = stickyProps[0]?.offset?.opened ?? Number.NaN;
    // default insets in jest are 0: rest padding is 24
    expect(opened).toBe(24 - KEYBOARD_PADDING);
    expect(stickyProps[0]?.offset?.closed).toBe(0);
  });

  it('sheets that do not opt in are never wrapped or moved', async () => {
    const screen = await render(
      <Sheet visible onClose={() => {}}>
        <Text>plain</Text>
      </Sheet>,
    );
    expect(screen.queryByTestId('keyboard-sticky')).toBeNull();
    expect(screen.getByText('plain')).toBeTruthy();
  });
});
