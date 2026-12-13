import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { strings } from '../ui/strings.ar';

/**
 * 8.1.2 — M6: the crash screen says its own thing.
 *
 * It used to render the PLAYER error copy for every error in the tree
 * («تعذر تشغيل هذا الفيديو» + «جارٍ التهيئة…», the second line never
 * finishing). Now: an unexpected error, close and reopen, send the log if it
 * repeats, with the raw trace behind a small details tap. Retry and the log
 * share stay.
 */
jest.mock('../ui/errorLog', () => ({
  appendErrorLog: jest.fn(),
  formatCapturedError: () => 'TRACE-BLOCK',
  shareErrorLog: jest.fn(async () => 'shared'),
}));

function Boom(): React.JSX.Element {
  throw new Error('kaboom');
}

let healthy = false;

describe('ErrorBoundary copy (M6)', () => {
  let quiet: jest.SpyInstance;
  beforeEach(() => {
    healthy = false;
    quiet = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    quiet.mockRestore();
  });

  it('shows the unexpected-error copy, not the player copy', async () => {
    await render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByText(strings.errorUnexpectedTitle)).toBeTruthy();
    expect(screen.getByText(strings.errorUnexpectedBody)).toBeTruthy();
    expect(screen.queryByText(strings.playError)).toBeNull();
    expect(screen.queryByText(strings.preparing)).toBeNull();
    expect(screen.getByText(strings.retry)).toBeTruthy();
  });

  it('keeps the raw trace behind a details tap, with the log share', async () => {
    await render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.queryByText('TRACE-BLOCK')).toBeNull();
    await fireEvent.press(screen.getByText(strings.errorDetailsShow));
    expect(screen.getByText('TRACE-BLOCK')).toBeTruthy();
    expect(screen.getByText(strings.sendErrorLog)).toBeTruthy();
    await fireEvent.press(screen.getByText(strings.errorDetailsHide));
    expect(screen.queryByText('TRACE-BLOCK')).toBeNull();
  });

  it('retry puts the tree back', async () => {
    function Flaky(): React.JSX.Element {
      if (!healthy) {
        throw new Error('kaboom');
      }
      return <Text>recovered</Text>;
    }
    await render(
      <ErrorBoundary
        onReset={() => {
          healthy = true;
        }}
      >
        <Flaky />
      </ErrorBoundary>,
    );
    await fireEvent.press(screen.getByText(strings.retry));
    expect(screen.getByText('recovered')).toBeTruthy();
  });
});
