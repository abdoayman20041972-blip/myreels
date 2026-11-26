import { SafeAreaProvider } from 'react-native-safe-area-context';
import { fireEvent, render } from '@testing-library/react-native';
import { TouchLock } from '../features/feed/TouchLock';
import { useUiStore } from '../state/uiStore';

jest.mock('../ui/Icon', () => ({ Icon: () => null }));
jest.mock('../ui/haptics', () => ({ hapticLight: jest.fn() }));

describe('TouchLock single tap', () => {
  it('one tap locks, one tap on the lock button unlocks', async () => {
    useUiStore.getState().setTouchLocked(false);
    const screen = await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 360, height: 800 },
          insets: { top: 24, bottom: 0, left: 0, right: 0 },
        }}
      >
        <TouchLock hidden={false} />
      </SafeAreaProvider>,
    );
    await fireEvent.press(screen.getByRole('button'));
    expect(useUiStore.getState().touchLocked).toBe(true);
    await fireEvent.press(screen.getByRole('button'));
    expect(useUiStore.getState().touchLocked).toBe(false);
  });
});
