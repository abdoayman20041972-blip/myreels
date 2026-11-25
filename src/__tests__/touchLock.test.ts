import { TOUCH_UNLOCK_HOLD_MS } from '@/domain/playerChrome';
import { useUiStore } from '@/state/uiStore';

describe('touch lock', () => {
  it('needs a two second hold to unlock', () => {
    expect(TOUCH_UNLOCK_HOLD_MS).toBe(2000);
  });
  it('lock state toggles in the ui store', () => {
    expect(useUiStore.getState().touchLocked).toBe(false);
    useUiStore.getState().setTouchLocked(true);
    expect(useUiStore.getState().touchLocked).toBe(true);
    useUiStore.getState().setTouchLocked(false);
    expect(useUiStore.getState().touchLocked).toBe(false);
  });
});
