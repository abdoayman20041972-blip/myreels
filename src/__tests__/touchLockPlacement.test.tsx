import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { render } from '@testing-library/react-native';
import { TouchLock } from '../features/feed/TouchLock';

jest.mock('../ui/Icon', () => ({ Icon: () => null }));

/**
 * The lock must never share the mute button's corner. The mute button is
 * pinned to the physical right by an LTR full-width row; the lock uses the
 * same swap-proof construction but aligns to the LEFT. A plain `left`/`start`
 * offset is flipped to the right by React Native under RTL, which is how the
 * lock ended up on top of the mute button.
 */
describe('TouchLock placement', () => {
  it('is an LTR full-width row aligned to the start (physical left)', async () => {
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
    const wrap = screen.root!.queryAll(
      (n) => n.props?.pointerEvents === 'box-none' && n.props?.style != null,
    )[0];
    const flat = StyleSheet.flatten(wrap.props.style);
    expect(flat.direction).toBe('ltr');
    expect(flat.alignItems).toBe('flex-start');
    expect(flat.left).toBe(0);
    expect(flat.right).toBe(0);
    expect(flat.start).toBeUndefined();
    expect(flat.end).toBeUndefined();
  });
});
