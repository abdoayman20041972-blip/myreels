import { Text } from 'react-native';
import { render } from '@testing-library/react-native';
import { Sheet, KEYBOARD_PADDING } from '../ui/Sheet';

let mockGap = 0;
let mockFloating = false;
const mockEnabled: boolean[] = [];
jest.mock('../ui/useSheetGap', () => ({
  useSheetGap: (_ref: unknown, enabled: boolean) => {
    mockEnabled.push(enabled);
    return enabled ? mockGap : 0;
  },
  useFloatingKeyboard: () => mockFloating,
  // 8.2.0 — the panel's height cap reads this; 0 = keyboard closed.
  useKeyboardHeightPx: () => 0,
  useStickyTranslate: () => () => null,
}));
const mockSticky: { offset?: { closed?: number; opened?: number } }[] = [];
jest.mock('react-native-keyboard-controller', () => {
  const { View } = jest.requireActual('react-native');
  return {
    KeyboardStickyView: (props: { children: React.ReactNode; offset?: object }) => {
      mockSticky.push(props as never);
      return <View testID="keyboard-sticky">{props.children}</View>;
    },
  };
});

beforeEach(() => {
  mockSticky.length = 0;
  mockEnabled.length = 0;
  mockFloating = false;
});

describe('Sheet + measured band (8.0.2, tested by tests)', () => {
  it('gap 0: offset unchanged, no fill (container reaches the screen bottom)', async () => {
    mockGap = 0;
    const screen = await render(
      <Sheet visible onClose={() => {}} keyboardLift inline>
        <Text>n</Text>
      </Sheet>,
    );
    expect(mockSticky[0]?.offset?.opened).toBe(24 - KEYBOARD_PADDING);
    expect(screen.queryByTestId('sheet-bottom-fill')).toBeNull();
  });

  it('gap 125: the band is added to the offset (cancels the double lift) and painted', async () => {
    mockGap = 125;
    const screen = await render(
      <Sheet visible onClose={() => {}} keyboardLift inline>
        <Text>n</Text>
      </Sheet>,
    );
    expect(mockSticky[0]?.offset?.opened).toBe(24 - KEYBOARD_PADDING + 125);
    expect(mockSticky[0]?.offset?.closed).toBe(0);
    const fill = screen.getByTestId('sheet-bottom-fill');
    expect(fill.props.pointerEvents).toBe('none');
  });

  it('Modal sheets are measured too (default)', async () => {
    mockGap = 30;
    await render(
      <Sheet visible onClose={() => {}} keyboardLift>
        <Text>n</Text>
      </Sheet>,
    );
    expect(mockSticky[0]?.offset?.opened).toBe(24 - KEYBOARD_PADDING + 30);
  });

  it('measureGap={false} (password sheets): not measured, no filler, base offset', async () => {
    mockGap = 125;
    const screen = await render(
      <Sheet visible onClose={() => {}} keyboardLift measureGap={false}>
        <Text>n</Text>
      </Sheet>,
    );
    expect(mockEnabled.every((e) => e === false)).toBe(true);
    expect(mockSticky[0]?.offset?.opened).toBe(24 - KEYBOARD_PADDING);
    expect(screen.queryByTestId('sheet-bottom-fill')).toBeNull();
  });

  it('only the sheets with the proven device symptom opt out of the measurement', () => {
    const fs = require('fs');
    const path = require('path');
    const dir = path.join(__dirname, '..');
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of fs.readdirSync(d)) {
        const p = path.join(d, n);
        if (fs.statSync(p).isDirectory()) {
          if (n !== '__tests__') walk(p);
        } else if (p.endsWith('.tsx')) {
          files.push(p);
        }
      }
    };
    walk(dir);
    const users = files
      .filter((f) => fs.readFileSync(f, 'utf8').includes('measureGap={false}'))
      .map((f) => path.basename(f))
      .sort();
    // 8.2.0 — FolderMetaSheet joined them: on the same phone its rename sheet
    // cut off its last row (the «تأكيد» button, then the name field) with and
    // without the keyboard, which is the identical symptom the password sheets
    // were opted out for. CreateFolderSheet's NAME step joined it for the same
    // reason: it is the same sheet the rename fix covered, with the same latent
    // bug (a Modal keyboard the lift never saw). Any other sheet must keep the
    // 8.0.4 measurement.
    expect(users).toEqual([
      'CreateFolderSheet.tsx',
      'FolderMetaSheet.tsx',
      'PasswordPrompt.tsx',
      'PasswordSheet.tsx',
    ]);
  });

  it('sheets without keyboardLift keep their position (band still painted)', async () => {
    mockGap = 125;
    const screen = await render(
      <Sheet visible onClose={() => {}}>
        <Text>n</Text>
      </Sheet>,
    );
    expect(screen.queryByTestId('keyboard-sticky')).toBeNull();
  });

  it('floating / zero-height keyboard (library PR #1731 not in 1.22.7): opened = 0, closed = 0', async () => {
    mockGap = 125;
    mockFloating = true;
    await render(
      <Sheet visible onClose={() => {}} keyboardLift inline>
        <Text>n</Text>
      </Sheet>,
    );
    expect(mockSticky[0]?.offset?.opened).toBe(0);
    expect(mockSticky[0]?.offset?.closed).toBe(0);
  });
});
