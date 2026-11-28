import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Dimensions, Keyboard, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import * as KC from 'react-native-keyboard-controller';
import { formatSheetDiag } from '../domain/sheetDiag';
import { overlay } from './theme';
import { useBottomInset } from './useBottomInset';

type ViewInstance = ComponentRef<typeof View>;
type Box = { y: number; h: number } | null;

type KbShared = { height: { value: number }; progress: { value: number } };
const noKb = (): KbShared | null => null;
// Module constant: the hook identity never changes, so the call order is stable.
const useKbShared: () => KbShared | null =
  (KC as unknown as { useReanimatedKeyboardAnimation?: () => KbShared }).useReanimatedKeyboardAnimation ?? noKb;

function measure(ref: RefObject<ViewInstance | null>, set: (b: Box) => void): void {
  const node = ref.current;
  if (!node) {
    set(null);
    return;
  }
  node.measureInWindow((_x: number, y: number, _w: number, h: number) => set({ y, h }));
}

/**
 * 8.0.3 DIAGNOSTIC overlay: temporary, red, inside the sheet panel, shown only
 * for sheets that pass a debugLabel. Samples every 400 ms.
 */
export function SheetDiag({
  label,
  containerRef,
  panelRef,
  gapUsed,
}: {
  label: string;
  containerRef: RefObject<ViewInstance | null>;
  panelRef: RefObject<ViewInstance | null>;
  gapUsed: number;
}): React.JSX.Element {
  const win = useWindowDimensions();
  const inset = useBottomInset();
  const shared = useKbShared();
  const [container, setContainer] = useState<Box>(null);
  const [panel, setPanel] = useState<Box>(null);
  const [kbRn, setKbRn] = useState(0);
  const [kbc, setKbc] = useState<{ height: number; progress: number } | null>(null);
  const [samples, setSamples] = useState(0);
  const sharedRef = useRef(shared);
  sharedRef.current = shared;

  useEffect(() => {
    const tick = (): void => {
      measure(containerRef, setContainer);
      measure(panelRef, setPanel);
      setKbRn(Math.max(0, Math.round(Keyboard.metrics?.()?.height ?? 0)));
      const s = sharedRef.current;
      setKbc(s ? { height: s.height.value, progress: s.progress.value } : null);
      setSamples((n) => n + 1);
    };
    tick();
    const id = setInterval(tick, 400);
    return () => clearInterval(id);
  }, [containerRef, panelRef]);

  const lines = formatSheetDiag({
    label,
    screenH: Dimensions.get('screen').height,
    windowH: win.height,
    inset,
    container,
    panel,
    gapUsed,
    kbRn,
    kbc,
    samples,
  });
  return (
    <View pointerEvents="none" style={styles.box} testID="sheet-diag">
      {lines.map((l, i) => (
        <Text key={i} style={styles.text}>
          {l}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // position absolute: the overlay never changes the panel's size or layout.
  box: {
    position: 'absolute',
    top: 2,
    left: 8,
    right: 8,
    zIndex: 1000,
    elevation: 1000,
    backgroundColor: 'rgba(200,0,0,0.88)',
    padding: 4,
  },
  text: { color: overlay.white, fontSize: 9, lineHeight: 11, fontFamily: 'monospace' },
});
