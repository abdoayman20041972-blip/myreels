import { act, fireEvent, render, renderHook } from '@testing-library/react-native';
import { Text } from 'react-native';
import { EndOfFeedCard } from '../features/feed/EndOfFeedCard';
import { MoreSheet } from '../features/feed/MoreSheet';
import { useDebouncedValue } from '../ui/useDebouncedValue';

/**
 * v5.6 frontend polish pack — behavior tests.
 *
 * - useDebouncedValue: the library search now runs on a debounced query, so
 *   the hook must hold back intermediate values and settle on the last one.
 * - EndOfFeedCard: the «رجوع» button used to render as a DEAD control on the
 *   home tab (onBack = null). It must disappear there and stay for scoped
 *   feeds that really can go back.
 * - MoreSheet: «حذف من الجهاز» must close the sheet BEFORE running the
 *   delete — a sheet left open behind the system dialog kept showing a video
 *   that the delete then removed from the queue.
 */

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fake: true })),
}));

jest.mock('../ui/Icon', () => ({ Icon: () => null }));
jest.mock('../ui/Sheet', () => ({
  Sheet: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SheetHandle: () => null,
}));
jest.mock('../ui/useAccent', () => ({
  // A stable accent without pulling the settings store into every test.
  useAccent: () => '#FF3B5C',
  withAlpha: (_hex: string, a: number) => `rgba(255,59,92,${a})`,
}));

describe('useDebouncedValue', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns the initial value immediately', async () => {
    const { result } = await renderHook(() => useDebouncedValue('a', 180));
    expect(result.current).toBe('a');
  });

  it('holds back a fast change until the delay elapses', async () => {
    const { result, rerender } = await renderHook(
      (props: { value: string }) => useDebouncedValue(props.value, 180),
      { initialProps: { value: 'a' } },
    );

    // flush the re-render + its effects first, THEN advance the clock
    await act(async () => {
      rerender({ value: 'ab' });
    });
    expect(result.current).toBe('a'); // inside the window: still held back

    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    expect(result.current).toBe('ab');
  });

  it('settles on the LAST value of a burst (no intermediate renders leak)', async () => {
    const { result, rerender } = await renderHook(
      (props: { value: string }) => useDebouncedValue(props.value, 180),
      { initialProps: { value: '' } },
    );
    await act(async () => {
      rerender({ value: 'a' });
      rerender({ value: 'ab' });
      rerender({ value: 'abc' });
    });
    await act(async () => {
      jest.advanceTimersByTime(220);
    });
    expect(result.current).toBe('abc');
  });
});

describe('EndOfFeedCard back button', () => {
  it('hides «رجوع» when there is no back action (home tab)', async () => {
    const screen = await render(<EndOfFeedCard onStartOver={() => {}} onBack={null} />);
    expect(screen.queryByText('رجوع')).toBeNull();
    expect(screen.getByText('ابدأ من جديد')).toBeTruthy();
  });

  it('keeps «رجوع» for scoped feeds that can go back', async () => {
    const onBack = jest.fn();
    const screen = await render(<EndOfFeedCard onStartOver={() => {}} onBack={onBack} />);
    expect(screen.getByText('رجوع')).toBeTruthy();
  });
});

describe('MoreSheet delete closes the sheet first', () => {
  const baseVideo = {
    id: 'v1',
    uri: 'file:///mock/v1.mp4',
    filename: 'clip.mp4',
    folder_id: 'f1',
    storage: 'gallery' as const,
    duration_ms: 1000,
    width: 100,
    height: 100,
    file_created_at: 1,
    file_modified_at: 1,
    added_to_library_at: 1,
    is_missing: 0 as const,
    is_hidden: 0 as const,
    is_private: 0 as const,
    watched_ms: 0,
    is_seen: 0 as const,
    seen_at: null,
    liked: 0 as const,
    liked_at: null,
    playback_rate: 1,
    playback_rate_custom: 0 as const,
    category: null,
    custom_name: null,
  };

  it('calls onClose() BEFORE onDelete() when «حذف من الجهاز» is pressed', async () => {
    const order: string[] = [];
    const screen = await render(
      <MoreSheet
        visible
        video={baseVideo}
        folderName="مجلد"
        onMarkUnseen={() => {}}
        onSpeed={() => {}}
        onToggleHidden={() => {}}
        onAddToFolder={() => {}}
        onMakeAppOnly={() => {}}
        onDelete={() => order.push('delete')}
        onExportToGallery={() => {}}
        onRename={() => {}}
        onClose={() => order.push('close')}
      />,
    );

    await fireEvent.press(screen.getByText('حذف من الجهاز'));
    expect(order).toEqual(['close', 'delete']);
  });
});

describe('debounced search wiring (smoke)', () => {
  it('renders text through the debounce pipeline without crashing', async () => {
    const Probe = () => {
      const value = useDebouncedValue('probe', 180);
      return <Text>{value}</Text>;
    };
    const screen = await render(<Probe />);
    expect(screen.getByText('probe')).toBeTruthy();
  });
});
