import { renderHook, waitFor } from '@testing-library/react-native';
import type { VideoRow } from '../data/types';

const mockExists = jest.fn();
jest.mock('../services/privateStore', () => ({ privateFileExists: (u: string) => mockExists(u) }));
jest.mock('../services/videoCrypto', () => ({
  decryptVideoForPlayback: async () => ({ ok: false, reason: 'error' }),
  deletePlaybackFile: () => undefined,
  markPlaybackInUse: () => undefined,
  setSpaceReclaimer: () => undefined,
  fileBytes: () => 1024,
  freeDiskBytes: () => 1e12,
  onForceWipe: () => () => undefined,
}));

import { usePlayableUri } from '../features/feed/usePlayableUri';

const row = { id: 'v1', uri: 'file:///x/a.mrlv', is_encrypted: 1 } as unknown as VideoRow;

describe('usePlayableUri lost state', () => {
  it('marks an encrypted row whose file is gone as lost (not recoverable)', async () => {
    mockExists.mockReturnValue(false);
    const { result } = await renderHook(() => usePlayableUri(row, true, false));
    await waitFor(() => expect(result.current.phase).toBe('error'));
    expect(result.current.lost).toBe(true);
  });

  it('a decrypt failure with the file present is a plain error, not lost', async () => {
    mockExists.mockReturnValue(true);
    const { result } = await renderHook(() => usePlayableUri(row, true, false));
    await waitFor(() => expect(result.current.phase).toBe('error'));
    expect(result.current.lost).toBe(false);
  });
});
