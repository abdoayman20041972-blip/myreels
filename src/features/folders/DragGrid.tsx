import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { reorderIds } from '@/domain/folderOverrides';
import { hapticSelect } from '@/ui/haptics';

/**
 * 8.2.0 — DRAG-TO-REORDER GRID (folders screen).
 *
 * His interaction, verbatim: press and hold a card, drag it up or down, and the
 * order settles where he drops it — like moving photos. No up/down buttons.
 *
 * Why this is hand-rolled and safe HERE, unlike the video grid: this grid is a
 * plain wrapping View, not a FlatList. Every cell is mounted for as long as it
 * is on the list, so a cell's frame never disappears mid-drag and nothing is
 * recycled under the finger. (The video grid IS virtualized; that one needs a
 * different answer, which is tracked separately.)
 *
 * The moving parts:
 *  - each cell reports its frame (relative to the grid) through onLayout;
 *  - a Pan gesture on a cell activates only after a LONG PRESS, so a tap still
 *    opens the folder and a vertical scroll of the screen still scrolls;
 *  - while dragging, the lifted cell follows the finger through shared values
 *    (no React re-render per frame) and the list order changes LIVE when the
 *    finger's center enters another cell's frame;
 *  - the offset is corrected by the slot jump on every reorder, so the card
 *    stays under the finger instead of jumping;
 *  - on release the resulting order is handed to the caller, which persists it.
 */

type CellFrame = { x: number; y: number; width: number; height: number };

export type DragGridProps = {
  /** The ids in display order. A changed list re-syncs the grid. */
  ids: readonly string[];
  /** Called once per drop with the full new order. */
  onReorder: (next: string[]) => void;
  /** The card to render for one id. */
  renderCell: (id: string) => ReactNode;
  /** Style of the wrapping cell (the grid owns the wrapper). */
  cellStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  /** Long-press delay before the drag takes over (ms). */
  longPressMs?: number;
  /**
   * Which ids may be dragged. Cards that answer false render in place with no
   * gesture at all — the «مجلد جديد» tile and the pseudo cards (المعجب بها,
   * الصور الخاصة, المخفي) are not part of any saved order.
   */
  movable?: (id: string) => boolean;
};

/** How much a lifted card grows. */
const LIFT_SCALE = 1.04;

function DragCell({
  id,
  index,
  onStart,
  onMove,
  onDrop,
  onLayout,
  dragging,
  movable,
  cellStyle,
  dragStyle,
  longPressMs,
  children,
}: {
  id: string;
  index: number;
  onStart: (id: string, index: number) => void;
  onMove: (rawX: number, rawY: number) => void;
  onDrop: () => void;
  onLayout: (id: string, event: LayoutChangeEvent) => void;
  dragging: boolean;
  movable: boolean;
  cellStyle?: StyleProp<ViewStyle>;
  /** The reanimated style of the lifted card (typed loosely: the shared-value
   *  transform type does not survive a prop boundary). */
  dragStyle: StyleProp<ViewStyle>;
  longPressMs: number;
  children: ReactNode;
}): React.JSX.Element {
  const gesture = useMemo(
    () =>
      Gesture.Pan()
        // The long press is what separates "open the folder" from "move it",
        // and it is why a normal screen scroll still works.
        .activateAfterLongPress(longPressMs)
        .onStart(() => {
          runOnJS(onStart)(id, index);
        })
        .onUpdate((event) => {
          // RNGH v3: translation is the offset from the gesture's start.
          runOnJS(onMove)(event.translationX, event.translationY);
        })
        .onFinalize(() => {
          runOnJS(onDrop)();
        }),
    [id, index, longPressMs, onStart, onMove, onDrop],
  );

  const body = (
    <Animated.View
      onLayout={(event) => onLayout(id, event)}
      style={[cellStyle, dragging && styles.lifted, dragging && dragStyle]}
    >
      {children}
    </Animated.View>
  );
  return movable ? <GestureDetector gesture={gesture}>{body}</GestureDetector> : body;
}

export function DragGrid({
  ids,
  onReorder,
  renderCell,
  cellStyle,
  style,
  longPressMs = 250,
  movable,
}: DragGridProps): React.JSX.Element {
  const [order, setOrder] = useState<string[]>(() => [...ids]);
  const orderRef = useRef<string[]>(order);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const draggingRef = useRef<string | null>(null);
  const dragIndex = useRef(-1);
  /** Where the dragged card's own slot currently sits (grid coordinates). */
  const slotOrigin = useRef({ x: 0, y: 0 });
  /** How far the finger has taken it from that slot. */
  const offset = useRef({ x: 0, y: 0 });
  /** Accumulated slot jumps folded in on every reorder, so the card never
   *  jumps out from under the finger. */
  const slotShift = useRef({ x: 0, y: 0 });
  const frames = useRef(new Map<string, CellFrame>());
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const droppingRef = useRef(false);

  // The caller's list is the source of truth (a rename, a new folder, a sync):
  // when it changes, the grid follows it.
  const signature = ids.join('|');
  useEffect(() => {
    const next = [...ids];
    orderRef.current = next;
    setOrder(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  const dragStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: LIFT_SCALE },
    ],
  }));

  const handleLayout = useCallback((id: string, event: LayoutChangeEvent) => {
    frames.current.set(id, event.nativeEvent.layout);
  }, []);

  const handleStart = useCallback(
    (id: string, index: number) => {
      const frame = frames.current.get(id);
      draggingRef.current = id;
      dragIndex.current = index;
      slotOrigin.current = { x: frame?.x ?? 0, y: frame?.y ?? 0 };
      offset.current = { x: 0, y: 0 };
      slotShift.current = { x: 0, y: 0 };
      translateX.value = 0;
      translateY.value = 0;
      setDraggingId(id);
      hapticSelect();
    },
    [translateX, translateY],
  );

  const handleMove = useCallback(
    (rawX: number, rawY: number) => {
      const id = draggingRef.current;
      if (!id) {
        return;
      }
      offset.current = { x: rawX + slotShift.current.x, y: rawY + slotShift.current.y };
      translateX.value = offset.current.x;
      translateY.value = offset.current.y;

      const list = orderRef.current;
      const from = dragIndex.current;
      const dragged = frames.current.get(id);
      if (!dragged || from < 0) {
        return;
      }
      // Where the card's CENTER is right now, in grid coordinates.
      const centerX = slotOrigin.current.x + offset.current.x + dragged.width / 2;
      const centerY = slotOrigin.current.y + offset.current.y + dragged.height / 2;
      let target = from;
      for (let i = 0; i < list.length; i += 1) {
        const frame = frames.current.get(list[i]);
        if (!frame) {
          continue;
        }
        if (
          centerX >= frame.x &&
          centerX <= frame.x + frame.width &&
          centerY >= frame.y &&
          centerY <= frame.y + frame.height
        ) {
          target = i;
          break;
        }
      }
      if (target === from) {
        return;
      }
      const next = reorderIds(list, from, target);
      const targetFrame = frames.current.get(list[target]);
      if (!next || !targetFrame) {
        return;
      }
      // The card is about to be laid out in the target slot: fold that jump
      // into the accumulated shift so it stays exactly under the finger.
      slotShift.current = {
        x: slotShift.current.x - (targetFrame.x - slotOrigin.current.x),
        y: slotShift.current.y - (targetFrame.y - slotOrigin.current.y),
      };
      offset.current = { x: rawX + slotShift.current.x, y: rawY + slotShift.current.y };
      slotOrigin.current = { x: targetFrame.x, y: targetFrame.y };
      translateX.value = offset.current.x;
      translateY.value = offset.current.y;
      dragIndex.current = target;
      orderRef.current = next;
      setOrder(next);
      hapticSelect();
    },
    [translateX, translateY],
  );

  const handleDrop = useCallback(() => {
    if (draggingRef.current == null || droppingRef.current) {
      return;
    }
    droppingRef.current = true;
    const finished = orderRef.current;
    draggingRef.current = null;
    dragIndex.current = -1;
    offset.current = { x: 0, y: 0 };
    slotShift.current = { x: 0, y: 0 };
    translateX.value = 0;
    translateY.value = 0;
    setDraggingId(null);
    hapticSelect();
    droppingRef.current = false;
    onReorder(finished);
  }, [onReorder, translateX, translateY]);

  return (
    <View style={[styles.grid, style]}>
      {order.map((id, index) => (
        <DragCell
          key={id}
          id={id}
          index={index}
          onStart={handleStart}
          onMove={handleMove}
          onDrop={handleDrop}
          onLayout={handleLayout}
          dragging={draggingId === id}
          movable={movable ? movable(id) : true}
          cellStyle={cellStyle}
          dragStyle={dragStyle as unknown as StyleProp<ViewStyle>}
          longPressMs={longPressMs}
        >
          {renderCell(id)}
        </DragCell>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  /** The lifted card must float over its neighbours while it is dragged. */
  lifted: {
    zIndex: 20,
    elevation: 12,
  },
});
