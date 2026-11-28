import { Text, StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { PASSWORD_SHEET_EXTRA_BOTTOM, Sheet } from '../ui/Sheet';
import { PasswordSheet } from '../features/security/PasswordSheet';

/**
 * 8.1.0 — the password sheets keep the confirm button clear of the bottom
 * (tested by tests: the padding; the real look needs his device).
 */
jest.mock('react-native-keyboard-controller', () => {
  const { View } = jest.requireActual('react-native');
  return {
    KeyboardStickyView: (p: { children: React.ReactNode }) => <View>{p.children}</View>,
    KeyboardEvents: { addListener: () => ({ remove: () => {} }) },
  };
});

const bottomPad = () =>
  StyleSheet.flatten(screen.getByTestId('sheet-panel').props.style).paddingBottom as number;

describe('sheet extraBottom', () => {
  it('adds nothing by default and the extra when asked', async () => {
    const first = await render(
      <Sheet visible onClose={() => {}} keyboardLift>
        <Text>a</Text>
      </Sheet>,
    );
    const base = bottomPad();
    await first.unmount();
    await render(
      <Sheet visible onClose={() => {}} keyboardLift extraBottom={PASSWORD_SHEET_EXTRA_BOTTOM}>
        <Text>a</Text>
      </Sheet>,
    );
    expect(bottomPad() - base).toBe(PASSWORD_SHEET_EXTRA_BOTTOM);
  });

  it('the password sheet passes the clearance', async () => {
    await render(
      <PasswordSheet visible mode="set" onDone={() => {}} onClose={() => {}} />,
    );
    expect(bottomPad()).toBeGreaterThanOrEqual(24 + PASSWORD_SHEET_EXTRA_BOTTOM);
  });
});
