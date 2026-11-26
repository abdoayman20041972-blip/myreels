import { render, fireEvent } from '@testing-library/react-native';
import { PinKeypad } from '../features/security/PinKeypad';

/**
 * The PIN keypad registers on touch-DOWN (onPressIn), not on release:
 * onPress silently cancelled taps whose finger drifted a hair or whose
 * move was claimed by a parent — the missed-tap complaint. A touch-down
 * alone must type the digit, with no press (release) ever fired.
 *
 * One root, re-rendered per case: RNTL v14 mounts are async and several
 * roots in one file race each other.
 */

jest.mock('../ui/Icon', () => ({ Icon: () => null }));

it('touch-down types, disables and confirms correctly', async () => {
  const onDigit = jest.fn();
  const onDelete = jest.fn();
  const onConfirm = jest.fn();
  const screen = await render(
    <PinKeypad
      disabled={false}
      canConfirm={false}
      deleteDisabled={false}
      onDigit={onDigit}
      onDelete={onDelete}
      onConfirm={onConfirm}
    />,
  );

  // A touch-down alone types the digit (no release).
  await fireEvent(screen.getByText('7'), 'pressIn');
  expect(onDigit).toHaveBeenCalledWith('7');
  expect(onDigit).toHaveBeenCalledTimes(1);
  await fireEvent(screen.getByText('0'), 'pressIn');
  expect(onDigit).toHaveBeenCalledWith('0');
  await fireEvent(screen.getByLabelText('حذف رقم'), 'pressIn');
  expect(onDelete).toHaveBeenCalledTimes(1);

  // A bare press (release) event types nothing: the release path is unwired.
  onDigit.mockClear();
  await fireEvent.press(screen.getByText('3'));
  expect(onDigit).not.toHaveBeenCalled();

  // The confirm key stays inert until 4 digits are in.
  await fireEvent(screen.getByLabelText('فتح'), 'pressIn');
  expect(onConfirm).not.toHaveBeenCalled();
  await screen.rerender(
    <PinKeypad
      disabled={false}
      canConfirm
      deleteDisabled={false}
      onDigit={onDigit}
      onDelete={onDelete}
      onConfirm={onConfirm}
    />,
  );
  await fireEvent(screen.getByLabelText('فتح'), 'pressIn');
  expect(onConfirm).toHaveBeenCalledTimes(1);

  // Locked out / verifying: every key ignores touches.
  onDigit.mockClear();
  await screen.rerender(
    <PinKeypad
      disabled
      canConfirm={false}
      deleteDisabled
      onDigit={onDigit}
      onDelete={onDelete}
      onConfirm={onConfirm}
    />,
  );
  await fireEvent(screen.getByText('5'), 'pressIn');
  await fireEvent(screen.getByText('0'), 'pressIn');
  fireEvent(screen.getByLabelText('حذف رقم'), 'pressIn');
  expect(onDigit).not.toHaveBeenCalled();
  expect(onDelete).toHaveBeenCalledTimes(1); // only the first, enabled tap
});
