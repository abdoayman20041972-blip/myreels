import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { VideoRow } from '../data/types';

const mockExists = jest.fn();
const mockDecrypt = jest.fn();
jest.mock('../services/privateStore', () => ({ privateFileExists: (u: string) => mockExists(u) }));
jest.mock('../services/videoCrypto', () => ({
  decryptVideoForPlayback: (...args: unknown[]) => mockDecrypt(...args),
  deletePlaybackFile: () => undefined,
  markPlaybackInUse: () => undefined,
  setSpaceReclaimer: () => undefined,
  fileBytes: () => 1024,
  freeDiskBytes: () => 1e12,
  onForceWipe: () => () => undefined,
}));

import { resetPlaybackWindowForTests } from '../services/playbackWindow';
import { usePlayableUri } from '../features/feed/usePlayableUri';

const row = { id: 'v1', uri: 'file:///x/a.mrlv', is_encrypted: 1 } as unknown as VideoRow;

describe('usePlayableUri retry', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetPlaybackWindowForTests();
    mockExists.mockReturnValue(true);
  });

  it('re-demands the decrypt after an error and reaches ready', async () => {
    mockDecrypt
      .mockResolvedValueOnce({ ok: false, reason: 'error', message: 'boom' })
      .mockResolvedValueOnce({ ok: true, uri: 'file:///cache/pb-v1.mp4' });

    const { result } = await renderHook(() => usePlayableUri(row, true, false));
    await waitFor(() => expect(result.current.phase).toBe('error'));
    expect(mockDecrypt).toHaveBeenCalledTimes(1);

    await act(async () => {
      result.current.retry();
    });
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    expect(mockDecrypt).toHaveBeenCalledTimes(2);
    expect(result.current.uri).toBe('file:///cache/pb-v1.mp4');
  });

  it('retry is stable and harmless for a plain (unencrypted) row', async () => {
    const plain = { id: 'p1', uri: 'content://m/1', is_encrypted: 0 } as unknown as VideoRow;
    const { result } = await renderHook(() => usePlayableUri(plain, true, false));
    expect(result.current.phase).toBe('plain');
    const first = result.current.retry;
    await act(async () => {
      result.current.retry();
    });
    expect(result.current.phase).toBe('plain');
    expect(result.current.retry).toBe(first);
    expect(mockDecrypt).not.toHaveBeenCalled();
  });
});
