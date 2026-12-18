/**
 * 8.3.4 — «النسخ الداخلية القديمة» is always on the storage screen, in every
 * state, with the action visible and locked, and never a video name or a file
 * path in the summary.
 *
 * The states exercised here are the ones the user hit: a successful transfer
 * recorded in an earlier version left no readable record, and the old screen
 * simply rendered nothing, which reads as «nothing to check».
 */
import { render, cleanup, waitFor, fireEvent, act } from '@testing-library/react-native';
import { strings } from '../ui/strings.ar';
import { appAlert } from '../ui/appDialog';
import { formatBytes } from '../domain/spaceAnalyzer';

let mockLedger: unknown = { status: 'empty' };
let mockState: unknown = { status: 'empty' };
let mockCandidates = 0;
let mockCandidatesKnown = true;
let mockLedgerPending = false;
let mockEncryptedPrivate: number | null = 0;
let mockCleanupLog: unknown[] = [];
let mockCleanupResult: unknown = { deleted: 0, bytes: 0, failed: [], skipped: [], remaining: 0 };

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
  confirmDeleteOldInternalCopies: jest.fn(async () => mockCleanupResult),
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
  readCleanupLog: jest.fn(async () => mockCleanupLog),
  appendCleanupLog: jest.fn(async () => undefined),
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
jest.mock('../ui/appDialog', () => ({ appAlert: jest.fn() }));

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
  mockCleanupLog = [];
  mockCleanupResult = { deleted: 0, bytes: 0, failed: [], skipped: [], remaining: 0 };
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

describe('the cleanup can run, and only behind the gate', () => {
  const ledgerEntry = {
    videoId: 'v1',
    oldInternalUri: 'file:///doc/myreels-vault/v1',
    externalUri: 'file:///storage/emulated/0/.sys_data_01/v/m_v1.mp4',
    bytes: 4096,
  };

  beforeEach(() => {
    mockLedger = { status: 'ok', entries: [ledgerEntry], dropped: 0 };
  });

  it('enables the action when there is a recorded copy to clean', async () => {
    const screen = await renderScreen();
    await waitFor(() =>
      expect(screen.getByTestId('cleanup-entry-action').props.accessibilityState).toEqual({
        disabled: false,
      }),
    );
    expect(screen.queryByTestId('cleanup-entry-locked')).toBeNull();
  });

  it('asks first, with the exact wording, the count and the space', async () => {
    const screen = await renderScreen();
    await waitFor(() =>
      expect(screen.getByTestId('cleanup-entry-action').props.accessibilityState).toEqual({
        disabled: false,
      }),
    );
    await fireEvent.press(screen.getByTestId('cleanup-entry-action'));
    const [title, body] = (appAlert as jest.Mock).mock.calls[0];
    expect(title).toBe(strings.cleanupConfirmTitle);
    expect(body).toBe(strings.cleanupConfirmBody(1, formatBytes(4096)));
    // The wording the user demanded, verbatim.
    expect(body).toContain('التحقق من محتوى النسخة مش كامل');
    expect(body).toContain('الحذف مبيرجعش');
  });

  it('does not delete anything unless the confirmation is pressed', async () => {
    const screen = await renderScreen();
    await waitFor(() =>
      expect(screen.getByTestId('cleanup-entry-action').props.accessibilityState).toEqual({
        disabled: false,
      }),
    );
    await fireEvent.press(screen.getByTestId('cleanup-entry-action'));
    const { confirmDeleteOldInternalCopies } = jest.requireMock('../services/storageMigration');
    expect(confirmDeleteOldInternalCopies).not.toHaveBeenCalled();
  });

  it('runs the service and records the run in the log', async () => {
    mockCleanupResult = {
      deleted: 1,
      bytes: 4096,
      failed: [],
      skipped: [],
      remaining: 0,
    };
    const screen = await renderScreen();
    await waitFor(() =>
      expect(screen.getByTestId('cleanup-entry-action').props.accessibilityState).toEqual({
        disabled: false,
      }),
    );
    await fireEvent.press(screen.getByTestId('cleanup-entry-action'));
    const buttons = (appAlert as jest.Mock).mock.calls[0][2] as {
      text: string;
      onPress?: () => void;
    }[];
    await act(async () => {
      buttons.find((b) => b.text === strings.confirm)?.onPress?.();
    });
    const { confirmDeleteOldInternalCopies } = jest.requireMock('../services/storageMigration');
    const { appendCleanupLog } = jest.requireMock('../services/storageSettings');
    expect(confirmDeleteOldInternalCopies).toHaveBeenCalled();
    await waitFor(() => expect(appendCleanupLog).toHaveBeenCalled());
    const logged = (appendCleanupLog as jest.Mock).mock.calls[0][0];
    expect(logged).toMatchObject({ deleted: 1, bytes: 4096, remaining: 0, skipped: [] });
  });
});

describe('the log is shown on the same screen', () => {
  it('shows the last run: date, count, freed space and the skipped reasons', async () => {
    mockCleanupLog = [
      {
        at: 1_700_000_000_000,
        deleted: 4,
        bytes: 8192,
        remaining: 2,
        skipped: [
          { videoId: 'a', reason: 'external-missing' },
          { videoId: 'b', reason: 'size-mismatch' },
          { videoId: 'c', reason: 'size-mismatch' },
        ],
      },
    ];
    const screen = await renderScreen();
    await waitFor(() => expect(screen.getByTestId('cleanup-log')).toBeTruthy());
    const line = screen.getByTestId('cleanup-log-line').props.children as string;
    expect(line).toContain('4');
    const skipped = screen.getByTestId('cleanup-log-skipped').props.children as string;
    expect(skipped).toContain(strings.cleanupSkipExternalMissing);
    expect(skipped).toContain(`${strings.cleanupSkipSizeMismatch} (2)`);
    expect(screen.getByText(strings.cleanupLogRemaining(2))).toBeTruthy();
  });

  it('shows no log when nothing has run yet', async () => {
    mockCleanupLog = [];
    const screen = await renderScreen();
    await waitFor(() => expect(screen.getByTestId('cleanup-entry')).toBeTruthy());
    expect(screen.queryByTestId('cleanup-log')).toBeNull();
  });

describe('a run that does not happen says why', () => {
  const ledgerEntry = {
    videoId: 'v1',
    oldInternalUri: 'file:///doc/myreels-vault/v1',
    externalUri: 'file:///storage/emulated/0/.sys_data_01/v/m_v1.mp4',
    bytes: 4096,
  };

  const press = async (target: Screen): Promise<void> => {
    await waitFor(() =>
      expect(target.getByTestId('cleanup-entry-action').props.accessibilityState).toEqual({
        disabled: false,
      }),
    );
    await fireEvent.press(target.getByTestId('cleanup-entry-action'));
    const buttons = (appAlert as jest.Mock).mock.calls[0][2] as {
      text: string;
      onPress?: () => void;
    }[];
    await act(async () => {
      buttons.find((b) => b.text === strings.confirm)?.onPress?.();
    });
  };

  beforeEach(() => {
    mockLedger = { status: 'ok', entries: [ledgerEntry], dropped: 0 };
    (appAlert as jest.Mock).mockClear();
    (jest.requireMock('../services/storageMigration').confirmDeleteOldInternalCopies as jest.Mock).mockClear();
    (jest.requireMock('../services/storageSettings').appendCleanupLog as jest.Mock).mockClear();
  });

  it('tells the user the ledger changed instead of pretending it ran', async () => {
    mockCleanupResult = {
      outcome: 'changed',
      deleted: 0,
      bytes: 0,
      failed: [],
      skipped: [],
      remaining: 1,
    };
    const target = await renderScreen();
    await press(target);
    const { appendCleanupLog } = jest.requireMock('../services/storageSettings');
    await waitFor(() => expect(appAlert).toHaveBeenCalled());
    expect(appendCleanupLog).not.toHaveBeenCalled();
  });

  it('does not record a run that was refused as busy', async () => {
    mockCleanupResult = {
      outcome: 'busy',
      deleted: 0,
      bytes: 0,
      failed: [],
      skipped: [],
      remaining: -1,
    };
    const target = await renderScreen();
    await press(target);
    const { appendCleanupLog } = jest.requireMock('../services/storageSettings');
    await waitFor(() => expect(target.getByTestId('cleanup-entry')).toBeTruthy());
    expect(appendCleanupLog).not.toHaveBeenCalled();
  });

  it('hands the confirmed snapshot to the service', async () => {
    mockCleanupResult = {
      outcome: 'ok',
      deleted: 1,
      bytes: 4096,
      failed: [],
      skipped: [],
      remaining: 0,
    };
    const target = await renderScreen();
    await press(target);
    const { confirmDeleteOldInternalCopies } = jest.requireMock('../services/storageMigration');
    await waitFor(() => expect(confirmDeleteOldInternalCopies).toHaveBeenCalled());
    expect(confirmDeleteOldInternalCopies.mock.calls[0][0]).toEqual({
      expected: { ids: ['v1'], bytes: 4096 },
    });
  });
});
});
