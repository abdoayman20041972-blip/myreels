import * as fs from 'fs';
import * as path from 'path';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { classifyEncryption, ENCRYPTION_LIST_CAP, type EncryptionRow } from '../domain/encryptionStatus';
import { EncryptionStatusCard } from '../features/security/EncryptionStatusCard';
import { useLibraryStore } from '../state/libraryStore';
import { useUiStore } from '../state/uiStore';
import { strings } from '../ui/strings.ar';

/** 8.0.4 encryption status: counts, reasons, tap-to-open, read-only guard (tested by tests). */
const MB = 1024 * 1024;
const LIMIT = 250 * MB;
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn() }) }));

const row = (id: string, o: Partial<EncryptionRow> = {}): EncryptionRow => ({
  id,
  folder_id: 'f1',
  filename: `${id}.mp4`,
  custom_name: null,
  uri: `file:///p/${id}.mp4`,
  storage: 'private',
  is_private: 1,
  is_hidden: 0,
  is_missing: 0,
  is_encrypted: 0,
  ...o,
});
const sizes: Record<string, number | null> = {};
const sizeOf = (r: EncryptionRow) => sizes[r.id] ?? null;

describe('classifyEncryption', () => {
  it('counts only the sweep set: hidden, missing, gallery and non app-only rows are in no number', () => {
    const rows = [
      row('enc', { is_encrypted: 1 }),
      row('plain'),
      row('hid', { is_hidden: 1 }),
      row('gone', { is_missing: 1 }),
      row('gal', { storage: 'gallery' }),
      row('notAppOnly', { is_private: 0 }),
    ];
    sizes.plain = 10 * MB;
    const s = classifyEncryption(rows, LIMIT, sizeOf);
    expect(s.total).toBe(2);
    expect(s.encrypted).toBe(1);
    expect(s.notEncrypted.map((i) => i.id)).toEqual(['plain']);
  });

  it('reasons: pending under the limit, exactly at the limit pending, over-limit, unknown size', () => {
    sizes.a = 10 * MB;
    sizes.b = LIMIT;
    sizes.c = LIMIT + 1;
    sizes.d = null;
    sizes.e = 0;
    const s = classifyEncryption([row('a'), row('b'), row('c'), row('d'), row('e')], LIMIT, sizeOf);
    expect(Object.fromEntries(s.notEncrypted.map((i) => [i.id, i.reason]))).toEqual({
      a: 'pending',
      b: 'pending',
      c: 'over-limit',
      d: 'unknown-size',
      e: 'unknown-size',
    });
  });

  it('uses the custom name when there is one', () => {
    sizes.n = MB;
    expect(classifyEncryption([row('n', { custom_name: 'اسمي' })], LIMIT, sizeOf).notEncrypted[0].name).toBe('اسمي');
  });

  it('never mutates its input', () => {
    const rows = [row('x'), row('y', { is_encrypted: 1 })];
    const copy = JSON.stringify(rows);
    classifyEncryption(rows, LIMIT, sizeOf);
    expect(JSON.stringify(rows)).toBe(copy);
  });
});

function setLibrary(rows: EncryptionRow[]) {
  useLibraryStore.setState({ videos: new Map(rows.map((r) => [r.id, r])) } as never);
}

describe('EncryptionStatusCard', () => {
  beforeEach(() => {
    mockPush.mockClear();
    for (const k of Object.keys(sizes)) delete sizes[k];
    useUiStore.setState({ showToast: jest.fn() } as never);
  });

  it('stats at most the drawn rows (50), not every row, and caches by id', async () => {
    const stat = jest.fn(sizeOf);
    const rows = [];
    for (let i = 0; i < 120; i += 1) {
      rows.push(row(`q${i}`));
      sizes[`q${i}`] = MB;
    }
    setLibrary(rows);
    await render(<EncryptionStatusCard limit={LIMIT} sizeOf={stat} />);
    expect(stat).toHaveBeenCalledTimes(ENCRYPTION_LIST_CAP);
    expect(screen.getByText(strings.encryptionStatusMore.replace('%1', '70'))).toBeTruthy();
    expect(screen.getByTestId('encryption-status-line').props.children).toBe(
      strings.encryptionStatusLine.replace('%1', '0').replace('%2', '120'),
    );
    // a new Map (as the encryption run publishes) re-uses the cached sizes
    await act(async () => {
      useLibraryStore.setState({ videos: new Map(useLibraryStore.getState().videos) } as never);
    });
    expect(stat).toHaveBeenCalledTimes(ENCRYPTION_LIST_CAP);
  });

  it('shows X of Y, the list with reasons, and caps the list at 50', async () => {
    const rows = [row('enc', { is_encrypted: 1 })];
    for (let i = 0; i < 52; i += 1) {
      rows.push(row(`p${i}`));
      sizes[`p${i}`] = MB;
    }
    setLibrary(rows);
    await render(<EncryptionStatusCard limit={LIMIT} sizeOf={sizeOf} />);
    expect(screen.getByTestId('encryption-status-line').props.children).toBe(
      strings.encryptionStatusLine.replace('%1', '1').replace('%2', '53'),
    );
    expect(screen.getAllByTestId(/^encryption-row-/)).toHaveLength(ENCRYPTION_LIST_CAP);
    expect(screen.getByText(strings.encryptionStatusMore.replace('%1', '2'))).toBeTruthy();
  });

  it('all encrypted', async () => {
    setLibrary([row('e', { is_encrypted: 1 })]);
    await render(<EncryptionStatusCard limit={LIMIT} sizeOf={sizeOf} />);
    expect(screen.getByText(strings.encryptionStatusAll)).toBeTruthy();
  });

  it('nothing app-only', async () => {
    setLibrary([]);
    await render(<EncryptionStatusCard limit={LIMIT} sizeOf={sizeOf} />);
    expect(screen.getByText(strings.encryptionStatusNone)).toBeTruthy();
  });

  it('renders nothing while the limit is loading', async () => {
    setLibrary([row('a')]);
    await render(<EncryptionStatusCard limit={null} sizeOf={sizeOf} />);
    expect(screen.queryByTestId('encryption-status')).toBeNull();
  });

  it('tap opens the video in its folder feed (navigation only)', async () => {
    sizes.a = MB;
    setLibrary([row('a', { folder_id: 'camera' })]);
    await render(<EncryptionStatusCard limit={LIMIT} sizeOf={sizeOf} />);
    await fireEvent.press(screen.getByTestId('encryption-row-a'));
    expect(mockPush).toHaveBeenCalledWith('/feed/camera?startVideoId=a');
  });

  it('a row that became missing or hidden since drawing does not navigate (toast)', async () => {
    const toast = jest.fn();
    useUiStore.setState({ showToast: toast } as never);
    sizes.a = MB;
    sizes.b = MB;
    setLibrary([row('a'), row('b')]);
    await render(<EncryptionStatusCard limit={LIMIT} sizeOf={sizeOf} />);
    // mutate WITHOUT re-render: the list still shows the stale rows
    const live = useLibraryStore.getState().videos as Map<string, EncryptionRow>;
    live.set('a', { ...row('a'), is_missing: 1 });
    live.delete('b');
    await fireEvent.press(screen.getByTestId('encryption-row-a'));
    await fireEvent.press(screen.getByTestId('encryption-row-b'));
    expect(mockPush).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(strings.encryptionVideoGone);
  });
});

describe('read-only guard', () => {
  it('the new modules import and call nothing that encrypts, decrypts or writes', () => {
    const root = path.join(__dirname, '..');
    for (const f of ['domain/encryptionStatus.ts', 'features/security/EncryptionStatusCard.tsx']) {
      const src = fs.readFileSync(path.join(root, f), 'utf8');
      // Every import (relative ones included) must be on this allow list.
      const imports = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
      for (const spec of imports) {
        expect([
          'react',
          'react-native',
          'expo-file-system',
          'expo-router',
          '@/state/libraryStore',
          '@/state/uiStore',
          '@/domain/spaceAnalyzer',
          '@/domain/encryptionStatus',
          '@/ui/strings.ar',
          '@/ui/theme',
          './videoCrypto',
        ]).toContain(spec);
      }
      expect(src.match(/import \{[^}]*\} from '\.\/videoCrypto'/)?.[0] ?? 'shouldAutoEncrypt').toContain('shouldAutoEncrypt');
      for (const bad of [
        'videoEncryption',
        'services/videoCrypto',
        'encryptVideoRow',
        'encryptVideoFile',
        'decryptVideoFile',
        'autoEncryptSweep',
        'markEncrypted',
        'markDecrypted',
        'runAsync',
        'setSetting',
        '.delete(',
        '.write(',
        '.move(',
        '.copy(',
      ]) {
        expect(src).not.toContain(bad);
      }
    }
  });
});
