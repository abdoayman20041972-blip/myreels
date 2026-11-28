import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { fireEvent, render } from '@testing-library/react-native';
import { TopBar } from '../features/feed/TopBar';
import { SideActions } from '../features/feed/SideActions';
import { TouchLock } from '../features/feed/TouchLock';
import { toggleMute } from '../features/feed/toggleMute';
import { useUiStore } from '../state/uiStore';

jest.mock('../ui/Icon', () => ({ Icon: () => null }));
jest.mock('../ui/haptics', () => ({ hapticLight: jest.fn(), hapticSelect: jest.fn() }));

const wrap = (node: React.ReactNode) => (
  <SafeAreaProvider
    initialMetrics={{
      frame: { x: 0, y: 0, width: 360, height: 800 },
      insets: { top: 24, bottom: 0, left: 0, right: 0 },
    }}
  >
    {node}
  </SafeAreaProvider>
);

describe('2: instant mute (tested by tests; feel needs his device)', () => {
  it('flips the player first, then the store, from the CURRENT store value', () => {
    const player = { muted: false };
    let muted = false;
    const order: string[] = [];
    const set = (m: boolean) => {
      order.push(`store:${m}`);
      muted = m;
    };
    const p = new Proxy(player, {
      set(t, k, v) {
        order.push(`player:${String(v)}`);
        (t as Record<string, unknown>)[k as string] = v;
        return true;
      },
    });
    expect(toggleMute(p, true, () => muted, set)).toBe(true);
    expect(order).toEqual(['player:true', 'store:true']);
    // a second tap right away unmutes, even though no re-render happened between
    expect(toggleMute(p, true, () => muted, set)).toBe(false);
    expect(player.muted).toBe(false);
  });

  it('an inactive item or no player only updates the store; a throwing player does not block it', () => {
    let muted = true;
    const set = (m: boolean) => {
      muted = m;
    };
    toggleMute(null, true, () => muted, set);
    expect(muted).toBe(false);
    const throwing = {
      set muted(_v: boolean) {
        throw new Error('released');
      },
      get muted() {
        return false;
      },
    };
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    toggleMute(throwing, true, () => muted, set);
    expect(muted).toBe(true);
  });

  it('the mute button has a wide hit area', async () => {
    const screen = await render(wrap(<TopBar muted={false} onMutePress={() => {}} />));
    const btn = screen.getByRole('button');
    expect(btn.props.hitSlop).toBeGreaterThanOrEqual(12);
  });
});

describe('3: the touch lock only locks', () => {
  const side = (locked: boolean, fns: Record<string, jest.Mock>) =>
    render(
      wrap(
        <SideActions
          locked={locked}
          liked={false}
          commentCount={0}
          bottomOffset={100}
          onLike={fns.like}
          onComments={fns.comments}
          onShare={fns.share}
          onCleanMode={fns.clean}
          speed={1}
          onSpeed={fns.speed}
          onMore={fns.more}
          onFullscreen={fns.full}
        />,
      ),
    );
  const mk = (): Record<string, jest.Mock> => ({
    like: jest.fn(),
    comments: jest.fn(),
    share: jest.fn(),
    clean: jest.fn(),
    speed: jest.fn(),
    more: jest.fn(),
    full: jest.fn(),
  });

  it('TouchLock no longer puts a touch-swallowing layer over the screen (it covered the hide button)', async () => {
    useUiStore.getState().setTouchLocked(true);
    const screen = await render(wrap(<TouchLock hidden={false} />));
    expect(screen.getAllByRole('button', { hidden: true }).length).toBeGreaterThan(0);
    // only the small lock button is touchable: no full-screen layer
    const full: unknown[] = [];
    const walk = (n: unknown): void => {
      if (!n || typeof n !== 'object') {
        return;
      }
      const node = n as { props?: { style?: unknown }; children?: unknown[] };
      const st = (StyleSheet.flatten(node.props?.style as object) ?? {}) as Record<string, unknown>;
      if (st.position === 'absolute' && st.top === 0 && st.bottom === 0) {
        full.push(n);
      }
      (node.children ?? []).forEach(walk);
    };
    walk(screen.toJSON());
    expect(full).toHaveLength(0);
    useUiStore.getState().setTouchLocked(false);
  });

  it('locked: every side button is dead except the hide button', async () => {
    const fns = mk();
    const screen = await side(true, fns);
    for (const b of screen.getAllByRole('button')) {
      await fireEvent.press(b);
    }
    expect(fns.clean).toHaveBeenCalledTimes(1);
    for (const k of ['like', 'comments', 'share', 'speed', 'more', 'full']) {
      expect(fns[k]).not.toHaveBeenCalled();
    }
  });

  it('unlocked: all of them work', async () => {
    const fns = mk();
    const screen = await side(false, fns);
    for (const b of screen.getAllByRole('button')) {
      await fireEvent.press(b);
    }
    for (const k of Object.keys(fns)) {
      expect(fns[k]).toHaveBeenCalledTimes(1);
    }
  });

  it('locked: the mute button is dead; unlocked it works', async () => {
    const onMute = jest.fn();
    const screen = await render(wrap(<TopBar locked muted={false} onMutePress={onMute} />));
    await fireEvent.press(screen.getByRole('button'));
    expect(onMute).not.toHaveBeenCalled();
    screen.unmount();
    const again = await render(wrap(<TopBar muted={false} onMutePress={onMute} />));
    await fireEvent.press(again.getByRole('button'));
    expect(onMute).toHaveBeenCalledTimes(1);
  });

});
