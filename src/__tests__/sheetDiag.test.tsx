import { StyleSheet, Text } from 'react-native';
import { render } from '@testing-library/react-native';
import { formatSheetDiag } from '../domain/sheetDiag';
import { Sheet } from '../ui/Sheet';

jest.mock('react-native-keyboard-controller', () => {
  const { View } = jest.requireActual('react-native');
  return {
    KeyboardStickyView: (p: { children: React.ReactNode }) => <View>{p.children}</View>,
    KeyboardEvents: { addListener: () => ({ remove: () => {} }) },
  };
});

const base = {
  label: 'notes',
  screenH: 1600,
  windowH: 1552,
  inset: 24,
  container: { y: 0, h: 1450 },
  panel: { y: 900, h: 500 },
  gapUsed: 0,
  kbRn: 0,
  kbc: null,
  samples: 3,
};

describe('formatSheetDiag (8.0.3 diagnostic, tested by tests)', () => {
  it('shows heights, container/panel boxes and distance below, keyboard closed', () => {
    const t = formatSheetDiag(base);
    expect(t[0]).toBe('DIAG 8.0.3 [notes] #3');
    expect(t[1]).toContain('screenH 1600');
    expect(t[2]).toContain('bottom 1450 below 150');
    expect(t[3]).toContain('bottom 1400 below 200');
    expect(t[6]).toBe('REAL GAP: keyboard closed');
  });
  it('real gap = keyboard top - panel bottom when the keyboard is up', () => {
    const t = formatSheetDiag({ ...base, kbRn: 400, kbc: { height: -400, progress: 1 }, panel: { y: 700, h: 500 } });
    expect(t[5]).toContain('kbc h -400 p 1');
    expect(t[6]).toContain('kbTop 1200 - panelBottom = 0');
    const gap = formatSheetDiag({ ...base, kbRn: 400, panel: { y: 600, h: 500 } });
    expect(gap[6]).toContain('= 100');
  });
  it('handles missing boxes', () => {
    const t = formatSheetDiag({ ...base, container: null, panel: null, kbRn: 300 });
    expect(t[2]).toBe('container: n/a');
    expect(t[3]).toBe('panel: n/a');
    expect(t[6]).toBe('REAL GAP: keyboard closed');
  });
});

describe('Sheet diagnostic overlay (tested by tests)', () => {
  it('only sheets with a debugLabel show it', async () => {
    const on = await render(
      <Sheet visible onClose={() => {}} debugLabel="x">
        <Text>a</Text>
      </Sheet>,
    );
    expect(on.getByTestId('sheet-diag')).toBeTruthy();
    await on.unmount();
    const off = await render(
      <Sheet visible onClose={() => {}}>
        <Text>a</Text>
      </Sheet>,
    );
    expect(off.queryByTestId('sheet-diag')).toBeNull();
  });

  it('the overlay is absolutely positioned: the panel keeps its normal size and children', async () => {
    const plain = await render(
      <Sheet visible onClose={() => {}}>
        <Text>a</Text>
      </Sheet>,
    );
    const plainKids = plain.getByTestId('sheet-panel').children.length;
    const plainStyle = StyleSheet.flatten(plain.getByTestId('sheet-panel').props.style);
    await plain.unmount();
    const dbg = await render(
      <Sheet visible onClose={() => {}} debugLabel="x">
        <Text>a</Text>
      </Sheet>,
    );
    const box = StyleSheet.flatten(dbg.getByTestId('sheet-diag').props.style);
    expect(box.position).toBe('absolute');
    expect(box.zIndex).toBeGreaterThan(0);
    const panel = dbg.getByTestId('sheet-panel');
    // the only in-flow child is the body; the overlay does not count in layout
    expect(panel.children.length).toBe(plainKids + 1);
    expect(StyleSheet.flatten(panel.props.style)).toEqual(plainStyle);
  });
});
