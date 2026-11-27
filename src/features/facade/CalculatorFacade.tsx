import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { absoluteFill } from '@/ui/theme';
import { calcArmStep } from '@/domain/facadeArm';
import { consumeFacadeKey, useFacadeStore } from '@/state/facadeStore';
import { isFacadeKey } from '@/services/facadeKey';
import { CALC_INITIAL, pinCandidate, pressCalc, type CalcKey } from '@/domain/facadeCalc';

/**
 * Disguise: a plain working calculator. The ONLY non-calculator behavior is
 * hidden: the key is the keys 1 2 3 and "=" (an ordinary result, 123). Only
 * after the key: a four-digit entry followed by "=" is offered to
 * `onPinCandidate` (it resolves true when it opened the real app), or a long
 * press on "=" calls `onSecret` (the real lock screen).
 */
type Props = {
  onPinCandidate?: (pin: string) => Promise<boolean>;
  onSecret?: () => void;
};

const ROWS: readonly (readonly { key: CalcKey; label: string; kind?: 'op' | 'fn' }[])[] = [
  [
    { key: 'C', label: 'C', kind: 'fn' },
    { key: 'NEG', label: '±', kind: 'fn' },
    { key: '%', label: '%', kind: 'fn' },
    { key: '/', label: '÷', kind: 'op' },
  ],
  [
    { key: '7', label: '7' },
    { key: '8', label: '8' },
    { key: '9', label: '9' },
    { key: '*', label: '×', kind: 'op' },
  ],
  [
    { key: '4', label: '4' },
    { key: '5', label: '5' },
    { key: '6', label: '6' },
    { key: '-', label: '−', kind: 'op' },
  ],
  [
    { key: '1', label: '1' },
    { key: '2', label: '2' },
    { key: '3', label: '3' },
    { key: '+', label: '+', kind: 'op' },
  ],
  [
    { key: '0', label: '0' },
    { key: '.', label: '.' },
    { key: 'DEL', label: '⌫', kind: 'fn' },
    { key: '=', label: '=', kind: 'op' },
  ],
];

export function CalculatorFacade({ onPinCandidate, onSecret }: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const [state, setState] = useState(CALC_INITIAL);
  // Lock-screen entry bookkeeping (refs: nothing visible changes).
  const seqRef = useRef('');

  const press = useCallback(
    (key: CalcKey) => {
      const step = calcArmStep(seqRef.current, key);
      seqRef.current = step.seq;
      if (step.candidate != null) {
        // The entry key (default 123) then "=": checked against the stored
        // key; an ordinary result either way.
        void isFacadeKey(step.candidate).then((ok) => {
          if (ok) {
            useFacadeStore.getState().armKey(Date.now());
          }
        });
      }
      if (key === '=') {
        const candidate = pinCandidate(state);
        if (candidate != null && onPinCandidate) {
          void onPinCandidate(candidate).then((opened) => {
            if (!opened) {
              setState((s) => pressCalc(s, '='));
            }
          });
          return;
        }
      }
      setState((s) => pressCalc(s, key));
    },
    [state, onPinCandidate],
  );

  const shown = state.entry.length > 9 ? state.entry.slice(0, 12) : state.entry;

  return (
    <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom + 8 }]}>
      <View style={styles.display}>
        <Text
          style={styles.displayText}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.4}
        >
          {shown}
        </Text>
      </View>
      <View style={styles.pad}>
        {ROWS.map((row, i) => (
          <View key={i} style={styles.row}>
            {row.map((b) => (
              <Pressable
                key={b.key}
                onPress={() => press(b.key)}
                onLongPress={
                  b.key === '='
                    ? () => {
                        if (consumeFacadeKey()) {
                          onSecret?.();
                        }
                      }
                    : undefined
                }
                delayLongPress={1500}
                style={({ pressed }) => [
                  styles.btn,
                  b.kind === 'op' && styles.btnOp,
                  b.kind === 'fn' && styles.btnFn,
                  pressed && { opacity: 0.7 },
                ]}
                accessibilityRole="button"
                accessibilityLabel={b.label}
              >
                <Text
                  style={[
                    styles.btnText,
                    b.kind === 'op' && { color: '#FFFFFF' },
                    b.kind === 'fn' && { color: '#000000' },
                  ]}
                >
                  {b.label}
                </Text>
              </Pressable>
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { ...absoluteFill, backgroundColor: '#000000', direction: 'ltr' },
  display: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    padding: 24,
    paddingBottom: 12,
  },
  displayText: { color: '#FFFFFF', fontSize: 84, fontWeight: '300', maxWidth: '100%' },
  pad: { paddingHorizontal: 12, gap: 12 },
  row: { flexDirection: 'row', gap: 12 },
  btn: {
    flex: 1,
    aspectRatio: 1,
    maxHeight: 84,
    borderRadius: 999,
    backgroundColor: '#333333',
    elevation: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnFn: { backgroundColor: '#A5A5A5' },
  btnOp: { backgroundColor: '#FF9F0A' },
  btnText: { color: '#FFFFFF', fontSize: 32, fontWeight: '400' },
});
