/**
 * 8.3.4 — «النسخ الداخلية القديمة» is always on the storage screen, in every
 * state, with the action visible and locked, and never a video name or a file
 * path in the summary.
 *
 * The states exercised here are the ones the user hit: a successful transfer
 * recorded in an earlier version left no readable record, and the old screen
 * simply rendered nothing, which reads as «nothing to check».
 */
import { render, cleanup, waitFor } from '@testing-library/react-native';
import { strings } from '../ui/strings.ar';

let mockLedger: unknown = { status: 'empty' };
let mockState: unknown = null;
let mockCandidates = 0;

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), push: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0 }) }));
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(async () => undefined),
  deactivateKeepAwake: jest.fn(),
}));
jest.mock('../features/security/DecoyGuard', () => ({
  DecoyGuard: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../ui/useScreenCapturePolicy', () => ({ useScreenCapturePolicy: () => undefined }));
jest.mock('../state/facadeStore', () => ({ facadeCovering: () => false }));
jest.mock('../state/uiStore', () => ({
  useUiStore: (sel: (s: unknown) => unknown) => sel({ showToast: jest.fn() }),
}));
jest.mock('../services/permissions', () => ({
  hasAllFilesAccess: () => true,
  requestAllFilesAccess: jest.fn(),
}));
jest.mock('../services/storageMigration', () => ({
  prepareMigration: jest.fn(async () => ({
    hasAccess: true,
    externalBase: 'file:///storage/emulated/0/.sys_data_01',
    foldersReady: true,
    candidates: Array.from({ length: mockCandidates }, (_, i) => ({
      id: `v${i}`,
      uri: `file:///doc/myreels-vault/v${i}`,
      sizeBytes: 1024,
    })),
    unmigratedTotalBytes: 0,
    largestFileBytes: 0,
    skippedUnencryptedVideos: 0,
    skippedPlaintextVaultPhotos: 0,
    trashBytes: 0,
    freeBytes: 40 * 1024 * 1024 * 1024,
    requiredBytes: 0,
    enoughSpace: true,
    missingBytes: 0,
  })),
  startMigration: jest.fn(),
  cleanupLeftoverParts: jest.fn(async () => ({ deleted: 0, bytes: 0 })),
  isMigrationPaused: () => false,
  pauseMigration: jest.fn(),
}));
jest.mock('../services/storageSettings', () => ({
  getMigrationState: jest.fn(async () => mockState),
  readMigrationLedger: jest.fn(async () => mockLedger),
}));
jest.mock('../services/storageUsage', () => ({
  scanStorageBreakdown: jest.fn(async () => ({
    internalBytes: 0,
    internal: [],
    externalBytes: 0,
    external: [],
    externalRootUri: 'file:///storage/emulated/0/.sys_data_01',
    externalReachable: true,
    externalFreeBytes: 40 * 1024 * 1024 * 1024,
  })),
}));
jest.mock('../ui/Icon', () => ({ Icon: () => null }));

import ExternalStorageScreen from '../app/settings/external-storage';

afterEach(async () => {
  await cleanup();
});

beforeEach(() => {
  mockLedger = { status: 'empty' };
  mockState = null;
  mockCandidates = 0;
});

const renderScreen = async () => {
  const screen = await render(<ExternalStorageScreen />);
  // The card renders on the first paint; wait for the async refresh to land.
  await waitFor(() => expect(screen.getByTestId('cleanup-entry-headline')).toBeTruthy());
  return screen;
};

type Screen = Awaited<ReturnType<typeof render>>;

const expectHeadline = async (screen: Screen, expected: string): Promise<void> => {
  await waitFor(() =>
    expect(screen.getByTestId('cleanup-entry-headline').props.children).toBe(expected),
  );
};

describe('the cleanup entry is always rendered', () => {
  it('shows up when there is no record at all', async () => {
    const screen = await renderScreen();
    expect(screen.getByText(strings.cleanupEntryTitle)).toBeTruthy();
    await expectHeadline(screen, strings.cleanupEntryNoRecordHeadline);
  });

  it('explains a per-file run instead of claiming there is nothing to check', async () => {
    mockState = { status: 'done', mode: 'per-file', movedCount: 4, updatedAt: 1_700_000_000_000 };
    const screen = await renderScreen();
    await expectHeadline(screen, strings.cleanupEntryPerFileHeadline);
  });

  it('does not claim a copy-all run was cleaned when its record is gone', async () => {
    mockState = {
      status: 'completed_copy_all',
      mode: 'copy-all',
      movedCount: 20,
      updatedAt: 1_700_000_000_000,
    };
    const screen = await renderScreen();
    await expectHeadline(screen, strings.cleanupEntryUnrecordedHeadline);
  });

  it('reports an unreadable record as unreadable, never as zero', async () => {
    mockLedger = { status: 'unreadable', reason: 'corrupt' };
    const screen = await renderScreen();
    await expectHeadline(screen, strings.cleanupEntryUnreadableHeadline);
    await waitFor(() =>
      expect(screen.getByTestId('cleanup-entry-detail').props.children).toBe(
        strings.cleanupEntryUnreadableDetail,
      ),
    );
  });

  it('counts a readable record and still locks the action', async () => {
    mockLedger = {
      status: 'ok',
      entries: [
        {
          videoId: 'v1',
          oldInternalUri: 'file:///doc/myreels-vault/v1',
          externalUri: 'file:///storage/emulated/0/.sys_data_01/v/m_v1.mp4',
          bytes: 4096,
        },
      ],
      dropped: 0,
    };
    const screen = await renderScreen();
    await expectHeadline(screen, strings.cleanupEntryLedgerHeadline(1, '4 KB'));
  });

  it('mentions the videos still waiting to move', async () => {
    mockCandidates = 3;
    const screen = await renderScreen();
    await waitFor(() => expect(screen.getByText(strings.cleanupEntryCandidates(3))).toBeTruthy());
  });

  it('always renders the risk note and the way back', async () => {
    const screen = await renderScreen();
    expect(screen.getByText(strings.cleanupEntryRisk)).toBeTruthy();
    expect(screen.getByText(strings.cleanupEntryRollback)).toBeTruthy();
  });
});

describe('the action stays visible and locked', () => {
  it('is rendered and disabled in every state', async () => {
    const states: unknown[] = [
      { status: 'empty' },
      { status: 'unreadable', reason: 'db' },
      { status: 'empty' },
    ];
    const migrations: unknown[] = [null, null, { status: 'done', mode: 'per-file', movedCount: 2, updatedAt: 1 }];
    for (let i = 0; i < states.length; i += 1) {
      mockLedger = states[i];
      mockState = migrations[i];
      const screen = await renderScreen();
      const action = screen.getByTestId('cleanup-entry-action');
      expect(action.props.accessibilityState).toEqual({ disabled: true });
      expect(screen.getByTestId('cleanup-entry-locked')).toBeTruthy();
      await cleanup();
    }
  });
});

describe('the summary never exposes the library', () => {
  it('shows no video name and no file path', async () => {
    mockLedger = {
      status: 'ok',
      entries: [
        {
          videoId: 'v-secret-name',
          oldInternalUri: 'file:///doc/myreels-vault/clip-name.mp4',
          externalUri: 'file:///storage/emulated/0/.sys_data_01/v/m_v-secret-name.mp4',
          bytes: 2048,
        },
      ],
      dropped: 0,
    };
    const screen = await renderScreen();
    const card = screen.getByTestId('cleanup-entry');
    const text = JSON.stringify(card.toJSON());
    expect(text).not.toContain('clip-name');
    expect(text).not.toContain('v-secret-name');
    expect(text).not.toContain('.sys_data_01');
    expect(text).not.toContain('/doc/myreels-vault');
  });
});
