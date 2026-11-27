/**
 * v7.3.3 — the seek bubble's delta line rendered «ث 1+» on device (the
 * Arabic unit pulled the sign to the far side; Android's bidi ignores the
 * Text style `direction`). The label is now one LRM-pinned string.
 */
import { act, render } from '@testing-library/react-native';
import { SeekBubble } from '../features/feed/SeekBubble';
import { useGestureOverlayStore } from '../state/gestureOverlayStore';

it('renders target and the LTR-pinned signed delta', async () => {
  const screen = await render(<SeekBubble />);
  await act(async () => {
    useGestureOverlayStore.getState().setSeek({ fromMs: 19_000, targetMs: 20_000 });
  });
  expect(screen.getByText('0:20')).toBeTruthy();
  expect(screen.getByText('\u200E+1 ث')).toBeTruthy();
  await act(async () => {
    useGestureOverlayStore.getState().setSeek({ fromMs: 20_000, targetMs: 16_000 });
  });
  expect(screen.getByText('\u200E-4 ث')).toBeTruthy();
});

it('renders nothing when no seek is live', async () => {
  const screen = await render(<SeekBubble />);
  await act(async () => {
    useGestureOverlayStore.getState().setSeek(null);
  });
  expect(screen.toJSON()).toBeNull();
});
