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
import { formatBytes } from '../domain/spaceAnalyzer';

let mockLedger: unknown = { status: 'empty' };
let mockState: unknown = { status: 'empty' };
let mockCandidates = 0;
let mockCandidatesKnown = true;
let mockLedgerPending = false;
let mockEncryptedPrivate: number | null = 0;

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
    candidatesKnown: mockCandidatesKnown,
    encryptedPrivateCount: mockEncryptedPrivate,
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
  getMigrationState: jest.fn(async () => ({
    status: 'idle',
    mode: 'copy-all',
    lastVideoId: null,
    movedCount: 0,
    movedBytes: 0,
    failedIds: [],
    updatedAt: 0,
  })),
  readMigrationState: jest.fn(async () => mockState),
  readMigrationLedger: jest.fn(async () =>
    mockLedgerPending ? new Promise(() => undefined) : mockLedger,
  ),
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

type Screen = Awaited<ReturnType<typeof render>>;

const headlineOf = (screen: Screen): unknown =>
  screen.getByTestId('cleanup-entry-headline').props.children;

const renderScreen = async (): Promise<Screen> => {
  const screen = await render(<ExternalStorageScreen />);
  await waitFor(() => expect(screen.getByTestId('cleanup-entry')).toBeTruthy());
  return screen;
};

const expectHeadline = async (screen: Screen, expected: string): Promise<void> => {
  await waitFor(() => expect(headlineOf(screen)).toBe(expected));
};

afterEach(async () => {
  await cleanup();
});

beforeEach(() => {
  mockLedger = { status: 'empty' };
  mockState = { status: 'empty' };
  mockCandidates = 0;
  mockCandidatesKnown = true;
  mockLedgerPending = false;
  mockEncryptedPrivate = 0;
});

describe('the cleanup entry is always rendered', () => {
  it('shows up when there is no record at all', async () => {
    const screen = await renderScreen();
    expect(screen.getByText(strings.cleanupEntryTitle)).toBeTruthy();
    await expectHeadline(screen, strings.cleanupEntryNoRecordHeadline);
  });

  it('describes a per-file run without claiming nothing is left', async () => {
    mockState = {
      status: 'ok',
      state: { status: 'done', mode: 'per-file', movedCount: 4, updatedAt: 1_700_000_000_000 },
    };
    const screen = await renderScreen();
    await expectHeadline(screen, strings.cleanupEntryPerFileHeadline);
    expect(screen.getByTestId('cleanup-entry-detail').props.children).toBe(
      strings.cleanupEntryPerFileDetail,
    );
    // The old wording promised «مفيش نسخ مستنية الحذف»; that claim is gone.
    expect(JSON.stringify(screen.getByTestId('cleanup-entry').toJSON())).not.toContain(
      'مفيش نسخ مستنية',
    );
  });

  it('does not claim a copy-all run was cleaned when its record is gone', async () => {
    mockState = {
      status: 'ok',
      state: {
        status: 'completed_copy_all',
        mode: 'copy-all',
        movedCount: 20,
        updatedAt: 1_700_000_000_000,
      },
    };
    const screen = await renderScreen();
    await expectHeadline(screen, strings.cleanupEntryUnrecordedHeadline);
  });

  it('reports an unreadable record as unreadable, never as zero', async () => {
    mockLedger = { status: 'unreadable', reason: 'corrupt' };
    const screen = await renderScreen();
    await expectHeadline(screen, strings.cleanupEntryUnreadableHeadline);
    expect(screen.getByTestId('cleanup-entry-detail').props.children).toBe(
      strings.cleanupEntryUnreadableDetail,
    );
  });

  it('reports an unreadable migration state instead of «no record»', async () => {
    mockState = { status: 'unreadable', reason: 'corrupt' };
    const screen = await renderScreen();
    await expectHeadline(screen, strings.cleanupEntryStateUnreadableHeadline);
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
    await waitFor(() =>
      expect(screen.getByText(strings.cleanupEntryCandidates(3))).toBeTruthy(),
    );
  });

  it('says the count is unknown instead of hiding it when the pre-flight failed', async () => {
    mockCandidates = 5;
    mockCandidatesKnown = false;
    const screen = await renderScreen();
    await expectHeadline(screen, strings.cleanupEntryNoRecordHeadline);
    expect(screen.getByText(strings.cleanupEntryCandidatesUnknown)).toBeTruthy();
    expect(screen.queryByText(strings.cleanupEntryCandidates(5))).toBeNull();
  });

  it('shows the dropped rows line, so a partly unreadable ledger is not the whole picture', async () => {
    mockLedger = { status: 'ok', entries: [{ bytes: 2048 }], dropped: 2 };
    const screen = await renderScreen();
    await expectHeadline(screen, strings.cleanupEntryLedgerHeadline(1, '2 KB'));
    expect(screen.getByText(strings.cleanupEntryDropped(2))).toBeTruthy();
  });

  it('keeps the card honest when one read fails and another succeeds', async () => {
    mockState = { status: 'unreadable', reason: 'db' };
    mockLedger = { status: 'empty' };
    const screen = await renderScreen();
    // The ledger read still landed, so the entry reports the state problem
    // instead of blanking out.
    await expectHeadline(screen, strings.cleanupEntryStateUnreadableHeadline);
    expect(screen.getByTestId('cleanup-entry')).toBeTruthy();
  });

  it('reports an interrupted run with a zero counter as unconfirmed', async () => {
    mockState = {
      status: 'ok',
      state: { status: 'running', mode: 'copy-all', movedCount: 0, updatedAt: 1_700_000_000_000 },
    };
    const screen = await renderScreen();
    await expectHeadline(screen, strings.cleanupEntryRunUnconfirmedHeadline);
  });

  it('always renders the risk note and the way back', async () => {
    const screen = await renderScreen();
    expect(screen.getByText(strings.cleanupEntryRisk)).toBeTruthy();
    expect(screen.getByText(strings.cleanupEntryRollback)).toBeTruthy();
  });
});

describe('before the reads land', () => {
  it('says it is still reading instead of «the record is unreadable»', async () => {
    mockLedgerPending = true;
    const screen = await renderScreen();
    await expectHeadline(screen, strings.cleanupEntryLoadingHeadline);
    expect(screen.getByTestId('cleanup-entry-detail').props.children).toBe(
      strings.cleanupEntryLoadingDetail,
    );
  });
});

describe('the action stays visible and locked', () => {
  it('is rendered and disabled in every state', async () => {
    const cases: { ledger: unknown; state: unknown }[] = [
      { ledger: { status: 'empty' }, state: { status: 'empty' } },
      { ledger: { status: 'unreadable', reason: 'db' }, state: { status: 'empty' } },
      { ledger: { status: 'empty' }, state: { status: 'unreadable', reason: 'db' } },
      {
        ledger: { status: 'empty' },
        state: {
          status: 'ok',
          state: { status: 'done', mode: 'per-file', movedCount: 2, updatedAt: 1 },
        },
      },
    ];
    for (const item of cases) {
      mockLedger = item.ledger;
      mockState = item.state;
      const screen = await renderScreen();
      // Wait for a settled state: the first paint is «loading».
      await waitFor(() =>
        expect(headlineOf(screen)).not.toBe(strings.cleanupEntryLoadingHeadline),
      );
      const action = screen.getByTestId('cleanup-entry-action');
      expect(action.props.accessibilityState).toEqual({ disabled: true });
      expect(screen.getByTestId('cleanup-entry-locked')).toBeTruthy();
      await cleanup();
    }
  });
});

describe('the summary never exposes the library', () => {
  it('shows no video name and no file path once the ledger state is on screen', async () => {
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
    // Wait for THIS state: the first paint is «loading», so a leak check that
    // ran then would prove nothing.
    await expectHeadline(screen, strings.cleanupEntryLedgerHeadline(1, '2 KB'));
    const text = JSON.stringify(screen.getByTestId('cleanup-entry').toJSON());
    expect(text).not.toContain('clip-name');
    expect(text).not.toContain('v-secret-name');
    expect(text).not.toContain('.sys_data_01');
    expect(text).not.toContain('/doc/myreels-vault');
  });
});

describe('the two counters are shown as what they are', () => {
  const doneState = {
    status: 'ok',
    state: {
      status: 'done',
      mode: 'per-file',
      movedCount: 263,
      movedBytes: 4_200_000_000,
      updatedAt: 1_700_000_000_000,
    },
  };

  it('labels the stored counter as the last move, not the current state', async () => {
    mockState = doneState;
    mockEncryptedPrivate = 269;
    const screen = await renderScreen();
    await expectHeadline(screen, strings.cleanupEntryPerFileHeadline);
    await waitFor(() =>
      expect(
        screen.getByText(strings.externalStorageLastMove(263, formatBytes(4_200_000_000))),
      ).toBeTruthy(),
    );
    // The old label read as a present-tense state.
    expect(JSON.stringify(screen.toJSON())).not.toContain('تم النقل');
  });

  it('shows the live encrypted-outside number', async () => {
    mockState = doneState;
    mockEncryptedPrivate = 269;
    const screen = await renderScreen();
    await waitFor(() =>
      expect(screen.getByTestId('transfer-live-outside').props.children).toBe(
        strings.externalStorageLiveOutside(269),
      ),
    );
  });

  it('explains the six videos encrypted after the last move', async () => {
    mockState = doneState;
    mockEncryptedPrivate = 269;
    const screen = await renderScreen();
    await waitFor(() =>
      expect(screen.getByTestId('transfer-after-move').props.children).toBe(
        strings.externalStorageEncryptedAfterMove(6),
      ),
    );
  });

  it('says the numbers agree when nothing was encrypted afterwards', async () => {
    mockState = doneState;
    mockEncryptedPrivate = 263;
    const screen = await renderScreen();
    await waitFor(() => expect(screen.getByText(strings.externalStorageCountsAgree)).toBeTruthy());
    expect(screen.queryByTestId('transfer-after-move')).toBeNull();
  });

  it('explains a history counter larger than the live set instead of showing a gap', async () => {
    mockState = doneState;
    mockEncryptedPrivate = 250;
    const screen = await renderScreen();
    await waitFor(() =>
      expect(screen.getByText(strings.externalStorageCountsHistory(263))).toBeTruthy(),
    );
    expect(screen.queryByTestId('transfer-after-move')).toBeNull();
  });

  it('says the live number is unknown rather than printing zero', async () => {
    mockState = doneState;
    mockEncryptedPrivate = null;
    const screen = await renderScreen();
    await waitFor(() =>
      expect(screen.getByText(strings.externalStorageLiveOutsideUnknown)).toBeTruthy(),
    );
    expect(screen.queryByTestId('transfer-live-outside')).toBeNull();
  });

  it('always says the encryption screen counts a different set', async () => {
    const screen = await renderScreen();
    await waitFor(() =>
      expect(screen.getByText(strings.externalStorageEncryptionSetNote)).toBeTruthy(),
    );
  });
});
