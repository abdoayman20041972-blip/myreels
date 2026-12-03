/**
 * Store write-through consistency tests (plan 8.2) with DB mocks.
 */

import * as videosRepo from '../data/videosRepo';
import * as settingsRepo from '../data/settingsRepo';
import { useLibraryStore, selectVideoById } from '../state/libraryStore';
import { useSettingsStore } from '../state/settingsStore';
import { createFeedStore } from '../state/feedStore';
import { useUiStore } from '../state/uiStore';
import type { VideoRow } from '../data/types';

// Shared fake db object: assertions compare it by deep equality, and since
// v3.0 it carries a withTransactionAsync FUNCTION (bulk batches wrap their
// writes in one tx) the factory and the assertions must reference the SAME
// object — Jest compares functions by reference.
const mockFakeDb = {
  __fake: true,
  withTransactionAsync: async (fn: () => Promise<void>) => fn(),
};

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => mockFakeDb),
}));

jest.mock('../data/videosRepo', () => ({
  setWatchProgress: jest.fn(async () => {}),
  recordWatchEvent: jest.fn(async () => {}),
  markUnseen: jest.fn(async () => {}),
  setLiked: jest.fn(async () => {}),
  setPlaybackRate: jest.fn(async () => {}),
  setHidden: jest.fn(async () => {}),
  resetWatchHistory: jest.fn(async () => {}),
  getAllVideos: jest.fn(async () => []),
  // v2.4 — private storage
  convertToPrivate: jest.fn(async () => {}),
  revertToGallery: jest.fn(async () => {}),
  relinkToGallery: jest.fn(async () => {}),
  setMissingState: jest.fn(async () => {}),
  backfillDuration: jest.fn(async () => {}),
  setCustomName: jest.fn(async () => {}),
}));

jest.mock('../data/foldersRepo', () => ({
  upsertFolders: jest.fn(async () => {}),
  getAllFolders: jest.fn(async () => []),
}));

jest.mock('expo-media-library/legacy', () => ({
  getAlbumsAsync: jest.fn(async () => [{ id: 'album-9', title: 'Download' }]),
}));

jest.mock('../services/permissions', () => ({
  hasVideoPermission: jest.fn(async () => true),
}));

jest.mock('../services/privateStore', () => ({
  copyGalleryFileToPrivate: jest.fn(async (_id: string, filename: string, area: string) => ({
    uri: `file://${area}/${filename}`,
    filename,
  })),
  moveWithinPrivate: jest.fn(async (_uri: string, filename: string, area: string) => ({
    uri: `file://${area}/${filename}`,
    filename,
  })),
  deleteFromGallery: jest.fn(async () => {}),
  deleteFromGalleryWithSurvivors: jest.fn(async (ids: string[]) => ({
    deleted: ids,
    survivors: [] as string[],
  })),
  deletePrivateFile: jest.fn(),
  exportPrivateToGallery: jest.fn(async (uri: string) => ({
    id: 'new-asset-1',
    uri: 'content://media/new-asset-1',
    filename: 'v1.mp4',
    duration: 30,
    width: 1080,
    height: 1920,
    creationTime: 111,
    modificationTime: 222,
    albumId: 'album-9',
    localUri: uri,
  })),
  privateFileExists: jest.fn(() => true),
  // 8.1.2 data-safety read-back: the export verifies the new asset before
  // deleting the sandbox copy.
  localFileBytes: jest.fn(() => 1234),
  exportedAssetBytes: jest.fn(async () => 1234),
}));

jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: {
    lastSyncAt: 'last_sync_at',
    hapticsEnabled: 'haptics_enabled',
    defaultSpeed: 'default_speed',
    hideWatched: 'hide_watched',
    appLockEnabled: 'app_lock_enabled',
    lockTimeoutSec: 'lock_timeout_sec',
    hiddenFolderVisible: 'hidden_folder_visible',
    hiddenPwSalt: 'hidden_pw_salt',
    hiddenPwHash: 'hidden_pw_hash',
    accentColor: 'accent_color',
    showActionLabels: 'show_action_labels',
    showFolderChip: 'show_folder_chip',
    showFilename: 'show_filename',
    progressThickness: 'progress_thickness',
    pipEnabled: 'pip_enabled',
    iconStyle: 'icon_style',
    autoScrollEnabled: 'auto_scroll_enabled',
    // v6.9 — the app-lock method model keys.
    appLockMethod: 'app_lock_method',
    appLockBiometricAlso: 'app_lock_biometric_also',
    appLockPasswordSalt: 'app_lock_password_salt',
    appLockPasswordHash: 'app_lock_password_hash',
    appLockPatternSalt: 'app_lock_pattern_salt',
    appLockPatternHash: 'app_lock_pattern_hash',
    appLockPinSalt: 'app_lock_pin_salt',
    appLockPinHash: 'app_lock_pin_hash',
    // L-08 — the persisted shared lockout counter.
    appLockFails: 'app_lock_fails',
    appLockLockUntil: 'app_lock_lock_until',
  },
  getSetting: jest.fn(async () => null),
  setSetting: jest.fn(async () => {}),
  deleteSetting: jest.fn(async () => {}),
}));

const fakeDb = mockFakeDb as unknown as never;

function makeVideo(overrides: Partial<VideoRow> = {}): VideoRow {
  return {
    id: 'v1',
    uri: 'file://v1.mp4',
    filename: 'v1.mp4',
    folder_id: 'f1',
    storage: 'gallery' as const,
    duration_ms: 20000,
    width: 1080,
    height: 1920,
    file_created_at: 100,
    file_modified_at: 100,
    added_to_library_at: 100,
    is_missing: 0,
    is_hidden: 0,
    is_private: 0,
    watched_ms: 0,
    is_seen: 0,
    seen_at: null,
    liked: 0,
    liked_at: null,
    playback_rate: 1,
    playback_rate_custom: 0,
    category: null,
    custom_name: null,
    ...overrides,
  };
}

function seedStore(videos: VideoRow[]): void {
  useLibraryStore.setState({
    hydrated: true,
    videos: new Map(videos.map((v) => [v.id, v])),
    folders: new Map(),
    commentCounts: {},
    lastSyncAt: null,
    syncing: false,
  });
  jest.clearAllMocks();
}

describe('libraryStore write-through', () => {
  beforeEach(() => {
    seedStore([makeVideo()]);
  });

  it('toggleLike writes DB then updates state (both directions)', async () => {
    await useLibraryStore.getState().toggleLike('v1');
    expect(videosRepo.setLiked).toHaveBeenCalledWith(fakeDb, 'v1', true, expect.any(Number));
    expect(useLibraryStore.getState().videos.get('v1')?.liked).toBe(1);

    await useLibraryStore.getState().toggleLike('v1');
    expect(videosRepo.setLiked).toHaveBeenLastCalledWith(fakeDb, 'v1', false, null);
    expect(useLibraryStore.getState().videos.get('v1')?.liked).toBe(0);
  });

  it('addWatchTime accumulates and marks seen once (threshold 16s for 20s video)', async () => {
    await useLibraryStore.getState().addWatchTime('v1', 5000);
    expect(videosRepo.setWatchProgress).toHaveBeenCalledWith(fakeDb, 'v1', 5000, false);
    expect(useLibraryStore.getState().videos.get('v1')?.watched_ms).toBe(5000);
    expect(useLibraryStore.getState().videos.get('v1')?.is_seen).toBe(0);

    await useLibraryStore.getState().addWatchTime('v1', 11000); // total 16000 >= 16000
    expect(videosRepo.setWatchProgress).toHaveBeenLastCalledWith(fakeDb, 'v1', 16000, true);
    const row = useLibraryStore.getState().videos.get('v1');
    expect(row?.is_seen).toBe(1);
    expect(row?.seen_at).not.toBeNull();

    // seen never auto-reverts even if watched decreases (not possible) or resets
    await useLibraryStore.getState().addWatchTime('v1', 500);
    expect(useLibraryStore.getState().videos.get('v1')?.is_seen).toBe(1);
  });

  it('setPlaybackRate writes per video and marks it customized', async () => {
    await useLibraryStore.getState().setPlaybackRate('v1', 1.5);
    expect(videosRepo.setPlaybackRate).toHaveBeenCalledWith(fakeDb, 'v1', 1.5);
    const row = useLibraryStore.getState().videos.get('v1');
    expect(row?.playback_rate).toBe(1.5);
    expect(row?.playback_rate_custom).toBe(1);
  });

  it('markUnseen resets watched/seen in DB and state', async () => {
    seedStore([makeVideo({ watched_ms: 9999, is_seen: 1, seen_at: 123 })]);
    await useLibraryStore.getState().markUnseen('v1');
    expect(videosRepo.markUnseen).toHaveBeenCalledWith(fakeDb, 'v1');
    const row = useLibraryStore.getState().videos.get('v1');
    expect(row).toMatchObject({ watched_ms: 0, is_seen: 0, seen_at: null });
  });

  it('resetWatchHistory clears seen for all videos; likes untouched', async () => {
    seedStore([
      makeVideo({ id: 'a', is_seen: 1, liked: 1, liked_at: 5 }),
      makeVideo({ id: 'b', watched_ms: 500 }),
    ]);
    await useLibraryStore.getState().resetWatchHistory();
    expect(videosRepo.resetWatchHistory).toHaveBeenCalledWith(fakeDb);
    const videos = useLibraryStore.getState().videos;
    expect(videos.get('a')).toMatchObject({ is_seen: 0, watched_ms: 0, liked: 1 });
    expect(videos.get('b')).toMatchObject({ is_seen: 0, watched_ms: 0 });
  });

  it('unknown video id is a no-op', async () => {
    await useLibraryStore.getState().toggleLike('nope');
    expect(videosRepo.setLiked).not.toHaveBeenCalled();
  });

  // ── v6.1 — in-app rename (custom_name) ──
  it('setCustomName trims, caps at 120 chars and updates the row', async () => {
    const long = 'x'.repeat(300);
    await useLibraryStore.getState().setCustomName('v1', `  ${long}  `);
    expect(videosRepo.setCustomName).toHaveBeenCalledWith(fakeDb, 'v1', 'x'.repeat(120));
    expect(useLibraryStore.getState().videos.get('v1')?.custom_name).toBe('x'.repeat(120));
  });

  it('setCustomName with an empty string clears the override', async () => {
    await useLibraryStore.getState().setCustomName('v1', '   ');
    expect(videosRepo.setCustomName).toHaveBeenCalledWith(fakeDb, 'v1', null);
    expect(useLibraryStore.getState().videos.get('v1')?.custom_name).toBe(null);
  });

  // ── v6.1 — watch events feed the stats screen ──
  it('addWatchTime also records an append-only watch event', async () => {
    await useLibraryStore.getState().addWatchTime('v1', 5000);
    expect(videosRepo.recordWatchEvent).toHaveBeenCalledWith(
      fakeDb,
      'v1',
      5000,
      expect.any(Number),
    );
  });
});

// ── Comprehensive-audit finding 4.4 — selectVideoById + the in-place Map
// contract documented on LibraryState.videos ──
describe('selectVideoById (per-row subscription contract)', () => {
  beforeEach(() => {
    seedStore([makeVideo(), makeVideo({ id: 'v2' })]);
  });

  it('returns the live row for a known id and null for unknown ids', () => {
    const state = useLibraryStore.getState();
    expect(selectVideoById('v1')(state)).toBe(state.videos.get('v1'));
    expect(selectVideoById('nope')(state)).toBeNull();
  });

  it('re-selects the UPDATED row after addWatchTime (per-row subscribers see progress)', async () => {
    const before = selectVideoById('v1')(useLibraryStore.getState());
    await useLibraryStore.getState().addWatchTime('v1', 5000);
    const after = selectVideoById('v1')(useLibraryStore.getState());
    expect(after?.watched_ms).toBe(5000);
    // A fresh row object is published for the watched video — that is the
    // re-render signal for per-row subscribers.
    expect(after).not.toBe(before);
  });

  it('CONTRACT: a non-seen-flip addWatchTime keeps the SAME Map reference (whole-Map subscribers stay idle)', async () => {
    const mapBefore = useLibraryStore.getState().videos;
    await useLibraryStore.getState().addWatchTime('v1', 1000);
    expect(useLibraryStore.getState().videos).toBe(mapBefore);
    // …while crossing the seen threshold still publishes a NEW Map so
    // derived collections (folder unseen counts) refresh immediately.
    await useLibraryStore.getState().addWatchTime('v1', 15000); // 16 s of 20 s
    expect(useLibraryStore.getState().videos).not.toBe(mapBefore);
    expect(useLibraryStore.getState().videos.get('v1')?.is_seen).toBe(1);
  });
});

describe('settingsStore persistence', () => {
  /** Key-based getSetting mock — order-independent (hydrate reads 15 keys). */
  function mockSettings(map: Record<string, string | null>): void {
    (settingsRepo.getSetting as jest.Mock).mockImplementation(
      async (_db: unknown, key: string) => map[key] ?? null,
    );
  }

  it('v3.1: hydrate never touches the session mute — the session-only policy', async () => {
    // Order-independent (audit F-05): `muted` is session state that hydrate
    // deliberately never reads or writes; sibling tests may have flipped it.
    // Seed it explicitly, then prove hydrate leaves it untouched.
    useSettingsStore.getState().setMuted(true);
    mockSettings({});
    await useSettingsStore.getState().hydrate();
    // The reels-audio policy: each process starts silent until the user
    // raises or lowers the hardware volume (or taps the speaker button).
    expect(useSettingsStore.getState().muted).toBe(true);
    expect(useSettingsStore.getState().hydrated).toBe(true);
  });

  it('v3.1: a legacy stored muted key is IGNORED — never read from the DB', async () => {
    // Old installs may still carry muted=0/1 and mute_on_launch rows; the
    // session state must not resurrect them.
    useSettingsStore.getState().setMuted(true); // order-independent seed (F-05)
    mockSettings({ muted: '0', mute_on_launch: '0' });
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().muted).toBe(true);
    // Stronger than the value assert: hydrate never even READS the key.
    const readKeys = (settingsRepo.getSetting as jest.Mock).mock.calls.map(
      (call) => call[1],
    );
    expect(readKeys).not.toContain('muted');
    expect(readKeys).not.toContain('mute_on_launch');
  });

  it('v3.1: setMuted flips the session state WITHOUT any DB write', async () => {
    (settingsRepo.setSetting as jest.Mock).mockClear();
    useSettingsStore.getState().setMuted(false);
    expect(useSettingsStore.getState().muted).toBe(false);
    useSettingsStore.getState().setMuted(true);
    expect(useSettingsStore.getState().muted).toBe(true);
    // Session-only: nothing may be persisted.
    expect(settingsRepo.setSetting).not.toHaveBeenCalled();
  });

  it('hydrate reads the Phase 2 settings (haptics/speed/hideWatched)', async () => {
    useSettingsStore.getState().setMuted(true); // order-independent seed (F-05)
    mockSettings({ haptics_enabled: '0', default_speed: '1.25', hide_watched: '1' });
    await useSettingsStore.getState().hydrate();
    const s = useSettingsStore.getState();
    expect(s.muted).toBe(true); // session state — untouched by hydrate
    expect(s.hapticsEnabled).toBe(false);
    expect(s.defaultSpeed).toBe(1.25);
    expect(s.hideWatched).toBe(true);
  });

  it('hydrate falls back to 1x on a corrupt stored speed', async () => {
    mockSettings({ default_speed: 'not-a-number' });
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().defaultSpeed).toBe(1);
  });

  it('Phase 2 setters persist their values', async () => {
    await useSettingsStore.getState().setHapticsEnabled(false);
    expect(settingsRepo.setSetting).toHaveBeenLastCalledWith(
      expect.anything(),
      'haptics_enabled',
      '0',
    );

    await useSettingsStore.getState().setDefaultSpeed(1.5);
    expect(settingsRepo.setSetting).toHaveBeenLastCalledWith(
      expect.anything(),
      'default_speed',
      '1.5',
    );

    await useSettingsStore.getState().setHideWatched(true);
    expect(settingsRepo.setSetting).toHaveBeenLastCalledWith(
      expect.anything(),
      'hide_watched',
      '1',
    );

    const s = useSettingsStore.getState();
    expect(s.hapticsEnabled).toBe(false);
    expect(s.defaultSpeed).toBe(1.5);
    expect(s.hideWatched).toBe(true);
  });
});

describe('settingsStore v2.1 fields', () => {
  function mockSettings(map: Record<string, string | null>): void {
    (settingsRepo.getSetting as jest.Mock).mockImplementation(
      async (_db: unknown, key: string) => map[key] ?? null,
    );
  }

  it('hydrate defaults: everything off/default except the ON-by-default toggles', async () => {
    useSettingsStore.getState().setMuted(true); // order-independent seed (F-05)
    mockSettings({});
    await useSettingsStore.getState().hydrate();
    const s = useSettingsStore.getState();
    // v3.1 — the session mute is never a hydrated default; it stays as
    // seeded (see the order-independent policy above).
    expect(s.muted).toBe(true);
    expect(s.accentColor).toBe('#CDF56A');
    expect(s.showActionLabels).toBe(true);
    expect(s.showFolderChip).toBe(true);
    expect(s.showFilename).toBe(true);
    expect(s.progressThickness).toBe(3);
    expect(s.appLockEnabled).toBe(false);
    expect(s.lockTimeoutSec).toBe(0);
    expect(s.hiddenFolderVisible).toBe(true);
    expect(s.hiddenPwSalt).toBeNull();
    expect(s.hiddenPwHash).toBeNull();
  });

  it('v3.1: the mute state survives hydrate untouched (no forced writes)', async () => {
    mockSettings({});
    (settingsRepo.setSetting as jest.Mock).mockClear();
    useSettingsStore.getState().setMuted(false); // user unmuted mid-session…
    await useSettingsStore.getState().hydrate(); // …then a re-hydrate must not
    // re-mute it: backgrounding/re-entering never touches the session state.
    expect(useSettingsStore.getState().muted).toBe(false);
    expect(settingsRepo.setSetting).not.toHaveBeenCalled();
  });

  describe('settingsStore app-lock method model (v6.9)', () => {
  /** Key-based getSetting mock — order-independent. */
  function mockSettings(map: Record<string, string | null>): void {
    (settingsRepo.getSetting as jest.Mock).mockImplementation(
      async (_db: unknown, key: string) => map[key] ?? null,
    );
  }

  beforeEach(() => {
    (settingsRepo.setSetting as jest.Mock).mockClear();
    (settingsRepo.deleteSetting as jest.Mock).mockClear();
  });

  it('hydrate: lock off → no method, whatever rows linger', async () => {
    mockSettings({ app_lock_enabled: '0', app_lock_method: 'pin' });
    await useSettingsStore.getState().hydrate();
    const s = useSettingsStore.getState();
    expect(s.appLockEnabled).toBe(false);
    expect(s.appLockMethod).toBeNull();
    expect(s.appLockBiometricAlso).toBe(false);
  });

  it('hydrate: legacy enabled+PIN migrates to pin (+companion: the mocked device has a fingerprint)', async () => {
    mockSettings({
      app_lock_enabled: '1',
      app_lock_pin_salt: 'deadbeefdeadbeefdeadbeefdeadbeef',
      app_lock_pin_hash: 'pin1$aa$bb',
    });
    await useSettingsStore.getState().hydrate();
    const s = useSettingsStore.getState();
    expect(s.appLockEnabled).toBe(true);
    expect(s.appLockMethod).toBe('pin');
    // jest.setup mocks expo-local-authentication as enrolled → companion on.
    expect(s.appLockBiometricAlso).toBe(true);
    // The migration persists its rows so it never runs twice.
    const writes = (settingsRepo.setSetting as jest.Mock).mock.calls.map(
      (c) => [c[1], c[2]] as [string, string],
    );
    expect(writes).toContainEqual(['app_lock_method', 'pin']);
    expect(writes).toContainEqual(['app_lock_biometric_also', '1']);
  });

  it('hydrate: legacy enabled WITHOUT a pin migrates to biometric', async () => {
    mockSettings({ app_lock_enabled: '1' });
    await useSettingsStore.getState().hydrate();
    const s = useSettingsStore.getState();
    expect(s.appLockEnabled).toBe(true);
    expect(s.appLockMethod).toBe('biometric');
    expect(s.appLockBiometricAlso).toBe(false); // biometric+biometric is illegal
    const writes = (settingsRepo.setSetting as jest.Mock).mock.calls.map(
      (c) => [c[1], c[2]] as [string, string],
    );
    expect(writes).toContainEqual(['app_lock_method', 'biometric']);
  });

  it('hydrate: a method-model row loads as-is (no re-migration writes)', async () => {
    mockSettings({
      app_lock_enabled: '1',
      app_lock_method: 'pattern',
      app_lock_biometric_also: '1',
      // L-05 — a secret method needs its salt+hash rows to stay enabled.
      app_lock_pattern_salt: 'a'.repeat(32),
      app_lock_pattern_hash: 'v2$20000$deadbeef',
    });
    await useSettingsStore.getState().hydrate();
    const s = useSettingsStore.getState();
    expect(s.appLockMethod).toBe('pattern');
    expect(s.appLockBiometricAlso).toBe(true); // device mock: enrolled
    // Nothing needed persisting — the row was already current.
    const writes = (settingsRepo.setSetting as jest.Mock).mock.calls.map(
      (c) => c[1] as string,
    );
    expect(writes).not.toContain('app_lock_method');
  });

  it('hydrate: a corrupt method row on an enabled lock falls back to the legacy migration', async () => {
    mockSettings({ app_lock_enabled: '1', app_lock_method: 'retina-scan' });
    await useSettingsStore.getState().hydrate();
    // No PIN → the legacy rule maps it onto biometric.
    expect(useSettingsStore.getState().appLockMethod).toBe('biometric');
  });
});

  it('accentColor is validated against the presets', async () => {
    mockSettings({ accent_color: '#123456' }); // not a preset -> default
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().accentColor).toBe('#CDF56A');

    // An accent saved by an older build (the old red/purple presets) is no
    // longer a preset: it falls back to the lime default.
    mockSettings({ accent_color: '#A855F7' });
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().accentColor).toBe('#CDF56A');

    mockSettings({ accent_color: '#8FE6F5' });
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().accentColor).toBe('#8FE6F5');
  });

  it('bad thickness/timeout values fall back to 3dp / immediate', async () => {
    mockSettings({ progress_thickness: '7', lock_timeout_sec: '999' });
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().progressThickness).toBe(3);
    expect(useSettingsStore.getState().lockTimeoutSec).toBe(0);
  });

  it('v7.0.8: pipEnabled stays OFF even when an older build saved it ON', async () => {
    mockSettings({ pip_enabled: '1' });
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().pipEnabled).toBe(false);
  });

  it('v2.1 setters persist their values', async () => {
    await useSettingsStore.getState().setAccentColor('#FFC9A3');
    expect(settingsRepo.setSetting).toHaveBeenLastCalledWith(
      expect.anything(),
      'accent_color',
      '#FFC9A3',
    );

    await useSettingsStore.getState().setProgressThickness(4);
    expect(settingsRepo.setSetting).toHaveBeenLastCalledWith(
      expect.anything(),
      'progress_thickness',
      '4',
    );

    await useSettingsStore.getState().setLockTimeoutSec(60);
    expect(settingsRepo.setSetting).toHaveBeenLastCalledWith(
      expect.anything(),
      'lock_timeout_sec',
      '60',
    );

    // v6.10.2 (S-10) — setAppLockEnabled is retired (the v6.9 method model
    // owns the lock); setHideWatched stands in as the plain boolean setter.
    await useSettingsStore.getState().setHideWatched(true);
    expect(settingsRepo.setSetting).toHaveBeenLastCalledWith(
      expect.anything(),
      'hide_watched',
      '1',
    );

    // A non-preset accent is rejected outright.
    await useSettingsStore.getState().setAccentColor('#000000');
    expect(useSettingsStore.getState().accentColor).toBe('#FFC9A3');
  });

  it('hidden password: set -> verify -> clear, with a minimum length', async () => {
    (settingsRepo.setSetting as jest.Mock).mockClear();
    // H-13 (تقرير المرحلة 6) — the floor for NEW passwords moved 4 → 6
    // (a 4-digit PBKDF2-20k hash is offline-crackable in under a second).
    await useSettingsStore.getState().setHiddenPassword('123'); // too short -> no-op
    expect(useSettingsStore.getState().hiddenPwHash).toBeNull();
    await useSettingsStore.getState().setHiddenPassword('12345'); // still short -> no-op
    expect(useSettingsStore.getState().hiddenPwHash).toBeNull();
    expect(settingsRepo.setSetting).not.toHaveBeenCalled();

    await useSettingsStore.getState().setHiddenPassword('123456');
    const s = useSettingsStore.getState();
    expect(s.hiddenPwSalt).toBeTruthy();
    expect(s.hiddenPwHash).toBeTruthy();
    expect(settingsRepo.setSetting).toHaveBeenCalledWith(
      expect.anything(),
      'hidden_pw_salt',
      s.hiddenPwSalt,
    );

    await expect(useSettingsStore.getState().verifyHiddenPassword('123456')).resolves.toBe(true);
    await expect(useSettingsStore.getState().verifyHiddenPassword('999999')).resolves.toBe(false);

    await useSettingsStore.getState().clearHiddenPassword();
    expect(useSettingsStore.getState().hiddenPwHash).toBeNull();
    expect(settingsRepo.deleteSetting).toHaveBeenCalledWith(
      expect.anything(),
      'hidden_pw_salt',
    );
    expect(settingsRepo.deleteSetting).toHaveBeenCalledWith(
      expect.anything(),
      'hidden_pw_hash',
    );
  });
});

describe('uiStore', () => {
  it('sheet open/close and clean mode toggle', () => {
    useUiStore.getState().openSheet('comments', 'v1');
    expect(useUiStore.getState().activeSheet).toBe('comments');
    expect(useUiStore.getState().sheetVideoId).toBe('v1');
    useUiStore.getState().closeSheet();
    expect(useUiStore.getState().activeSheet).toBe(null);

    useUiStore.getState().toggleCleanMode();
    expect(useUiStore.getState().cleanMode).toBe(true);
    useUiStore.getState().toggleCleanMode();
    expect(useUiStore.getState().cleanMode).toBe(false);
  });

  it('toast shows and hides', () => {
    useUiStore.getState().showToast('test');
    expect(useUiStore.getState().toast?.message).toBe('test');
    useUiStore.getState().hideToast();
    expect(useUiStore.getState().toast).toBe(null);
  });
});

describe('comment counts', () => {
  it('bump up and down', () => {
    seedStore([makeVideo()]);
    useLibraryStore.getState().bumpCommentCount('v1', 1);
    useLibraryStore.getState().bumpCommentCount('v1', 1);
    expect(useLibraryStore.getState().commentCounts['v1']).toBe(2);
    useLibraryStore.getState().bumpCommentCount('v1', -2);
    expect(useLibraryStore.getState().commentCounts['v1']).toBeUndefined();
  });
});

describe('folder counts (derived)', () => {
  it('counts exclude missing and split seen/unseen', () => {
    const { computeFolderCounts, computePseudoCounts } = require('../state/libraryStore');
    seedStore([
      makeVideo({ id: 'a', is_seen: 0 }),
      makeVideo({ id: 'b', is_seen: 1 }),
      makeVideo({ id: 'c', is_missing: 1 }),
    ]);
    const counts = computeFolderCounts(useLibraryStore.getState().videos);
    expect(counts['f1']).toEqual({ total: 2, unseen: 1 });
    const pseudo = computePseudoCounts(useLibraryStore.getState().videos);
    expect(pseudo.all).toEqual({ total: 2, unseen: 1 });
    expect(pseudo.liked).toEqual({ total: 0, unseen: 0 });
  });

  it('the encrypted pseudo folder counts only visible encrypted videos', () => {
    const { computePseudoCounts } = require('../state/libraryStore');
    seedStore([
      makeVideo({ id: 'a', is_encrypted: 1, is_seen: 0 }),
      makeVideo({ id: 'b', is_encrypted: 1, is_seen: 1 }),
      makeVideo({ id: 'c', is_encrypted: 0 }),
      makeVideo({ id: 'd', is_encrypted: 1, is_missing: 1 }),
    ]);
    const pseudo = computePseudoCounts(useLibraryStore.getState().videos);
    expect(pseudo.encrypted).toEqual({ total: 2, unseen: 1 });
  });
});

describe('home-tab unseen badge (Phase 3)', () => {
  it('is undefined when there is nothing unseen', () => {
    const { unseenBadgeLabel } = require('../state/libraryStore');
    seedStore([
      makeVideo({ id: 'a', is_seen: 1 }),
      makeVideo({ id: 'b', is_seen: 0, is_missing: 1 }), // missing unseen does not count
    ]);
    expect(unseenBadgeLabel(useLibraryStore.getState().videos)).toBeUndefined();
  });

  it('counts unseen non-missing videos', () => {
    const { unseenBadgeLabel } = require('../state/libraryStore');
    seedStore([
      makeVideo({ id: 'a', is_seen: 0 }),
      makeVideo({ id: 'b', is_seen: 0 }),
      makeVideo({ id: 'c', is_seen: 1 }),
    ]);
    expect(unseenBadgeLabel(useLibraryStore.getState().videos)).toBe('2');
  });

  it('caps at 99+ and stays a short label for huge libraries', () => {
    const { unseenBadgeLabel } = require('../state/libraryStore');
    const many = Array.from({ length: 500 }, (_, i) =>
      makeVideo({ id: `v${i}`, is_seen: i % 2 === 0 ? 0 : 1 }),
    );
    // 250 unseen — the label must cap, not grow with the library.
    expect(unseenBadgeLabel(new Map(many.map((v) => [v.id, v])))).toBe('99+');
  });
});

describe('hidden folder -> vault (v2.4: real file moves)', () => {
  const privateStore = jest.requireMock('../services/privateStore');

  it('hides a GALLERY video: copy -> convert -> delete-from-gallery, row flips to private', async () => {
    seedStore([makeVideo()]);
    const outcome = await useLibraryStore.getState().setVideoHidden('v1', true);
    expect(outcome).toBe('ok');
    expect(privateStore.copyGalleryFileToPrivate).toHaveBeenCalledWith('v1', 'v1.mp4', 'vault', 'file://v1.mp4');
    expect(videosRepo.convertToPrivate).toHaveBeenCalledWith(fakeDb, 'v1', {
      uri: 'file://vault/v1.mp4',
      filename: 'v1.mp4',
      hidden: true,
      appOnly: false,
    });
    expect(privateStore.deleteFromGalleryWithSurvivors).toHaveBeenCalledWith(['v1']);
    const row = useLibraryStore.getState().videos.get('v1');
    expect(row?.is_hidden).toBe(1);
    expect(row?.storage).toBe('private');
    expect(row?.uri).toBe('file://vault/v1.mp4');
  });

  it('rolls everything back when the system delete dialog is denied', async () => {
    seedStore([makeVideo()]);
    (privateStore.deleteFromGalleryWithSurvivors as jest.Mock).mockResolvedValueOnce({
      deleted: [],
      survivors: ['v1'],
    });
    const outcome = await useLibraryStore.getState().setVideoHidden('v1', true);
    expect(outcome).toBe('denied');
    expect(videosRepo.revertToGallery).toHaveBeenCalledWith(fakeDb, 'v1', {
      uri: 'file://v1.mp4',
      filename: 'v1.mp4',
      isHidden: false,
      folderId: 'f1',
    });
    expect(privateStore.deletePrivateFile).toHaveBeenCalledWith('file://vault/v1.mp4');
    const row = useLibraryStore.getState().videos.get('v1');
    expect(row?.is_hidden).toBe(0);
    expect(row?.storage).toBe('gallery');
    expect(row?.uri).toBe('file://v1.mp4');
  });

  it('unhides a PRIVATE vault video by relinking it to the new gallery asset', async () => {
    seedStore([
      makeVideo({ storage: 'private', is_hidden: 1, uri: 'file://vault/v1.mp4' }),
    ]);
    const outcome = await useLibraryStore.getState().setVideoHidden('v1', false);
    expect(outcome).toBe('ok');
    expect(videosRepo.relinkToGallery).toHaveBeenCalled();
    expect(privateStore.deletePrivateFile).toHaveBeenCalledWith('file://vault/v1.mp4');
    const state = useLibraryStore.getState();
    expect(state.videos.has('v1')).toBe(false);
    const row = state.videos.get('new-asset-1');
    expect(row?.storage).toBe('gallery');
    expect(row?.is_hidden).toBe(0);
    expect(row?.folder_id).toBe('album-9');
    expect(row?.duration_ms).toBe(30000);
  });

  it('unhides a LEGACY (pre-v2.4) gallery hidden row with a plain flag flip', async () => {
    seedStore([makeVideo({ is_hidden: 1 })]);
    const outcome = await useLibraryStore.getState().setVideoHidden('v1', false);
    expect(outcome).toBe('ok');
    expect(videosRepo.setHidden).toHaveBeenCalledWith(fakeDb, 'v1', false);
    expect(useLibraryStore.getState().videos.get('v1')?.is_hidden).toBe(0);
  });

  it('hides a PRIVATE download by moving it inside the sandbox (no system dialog)', async () => {
    seedStore([makeVideo({ storage: 'private', uri: 'file://downloads/v1.mp4' })]);
    const outcome = await useLibraryStore.getState().setVideoHidden('v1', true);
    expect(outcome).toBe('ok');
    expect(privateStore.moveWithinPrivate).toHaveBeenCalledWith(
      'file://downloads/v1.mp4',
      'v1.mp4',
      'vault',
    );
    expect(privateStore.deleteFromGallery).not.toHaveBeenCalled();
    const row = useLibraryStore.getState().videos.get('v1');
    expect(row?.is_hidden).toBe(1);
    expect(row?.uri).toBe('file://vault/v1.mp4');
  });

  it('movePrivateToGallery exports a download and relinks the row', async () => {
    seedStore([makeVideo({ storage: 'private', uri: 'file://downloads/v1.mp4' })]);
    const outcome = await useLibraryStore.getState().movePrivateToGallery('v1');
    expect(outcome).toBe('ok');
    expect(useLibraryStore.getState().videos.has('v1')).toBe(false);
    expect(useLibraryStore.getState().videos.get('new-asset-1')?.storage).toBe('gallery');
  });

  it('setVideoHidden is a no-op for unknown ids and same-state writes', async () => {
    seedStore([makeVideo()]);
    expect(await useLibraryStore.getState().setVideoHidden('nope', true)).toBe('no-op');
    expect(await useLibraryStore.getState().setVideoHidden('v1', false)).toBe('no-op');
    expect(videosRepo.setHidden).not.toHaveBeenCalled();
    expect(privateStore.copyGalleryFileToPrivate).not.toHaveBeenCalled();
  });

  it('hidden videos leave the folder counts, pseudo counts and badge', () => {
    const { unseenBadgeLabel, computeFolderCounts, computePseudoCounts } =
      require('../state/libraryStore');
    seedStore([
      makeVideo({ id: 'vis', is_seen: 0 }),
      makeVideo({ id: 'hid', is_seen: 0, is_hidden: 1 }),
      makeVideo({ id: 'gone', is_seen: 0, is_missing: 1 }),
    ]);
    expect(computeFolderCounts(useLibraryStore.getState().videos)['f1']).toEqual({
      total: 1,
      unseen: 1,
    });
    expect(computePseudoCounts(useLibraryStore.getState().videos).all).toEqual({
      total: 1,
      unseen: 1,
    });
    expect(unseenBadgeLabel(useLibraryStore.getState().videos)).toBe('1');
    // v6.8.1 — computeHiddenCount removed with the hidden-count UI (no
    // surface displays the hidden folder's size anymore).
  });

  it('uiStore hiddenUnlocked toggles', () => {
    useUiStore.getState().setHiddenUnlocked(true);
    expect(useUiStore.getState().hiddenUnlocked).toBe(true);
    useUiStore.getState().setHiddenUnlocked(false);
    expect(useUiStore.getState().hiddenUnlocked).toBe(false);
  });
});

describe('feedStore hidden scope + removeFromQueue (v2.1)', () => {
  it('the hidden feed contains ONLY hidden videos; others exclude them', () => {
    seedStore([
      makeVideo({ id: 'vis1' }),
      makeVideo({ id: 'hid1', is_hidden: 1 }),
      makeVideo({ id: 'hid2', is_hidden: 1 }),
    ]);
    const store = createFeedStore();
    store.getState().openFeed({ scope: 'hidden' });
    expect([...store.getState().queue].sort()).toEqual(['hid1', 'hid2']);

    store.getState().openFeed({ scope: 'general' });
    expect(store.getState().queue).toEqual(['vis1']);

    store.getState().openFeed({ scope: 'liked' });
    expect(store.getState().queue).toEqual([]);
  });

  it('removeFromQueue drops the id and keeps the user on a sane index', () => {
    const store = createFeedStore();
    store.getState().openFeed({ scope: 'hidden' });
    store.getState().setActiveIndex(1); // standing on hid? — set explicitly below
    store.setState({ queue: ['a', 'b', 'c', 'd'], activeIndex: 1 });

    store.getState().removeFromQueue('c'); // after the active one
    expect(store.getState().queue).toEqual(['a', 'b', 'd']);
    expect(store.getState().activeIndex).toBe(1);

    store.getState().removeFromQueue('a'); // before the active one
    expect(store.getState().queue).toEqual(['b', 'd']);
    expect(store.getState().activeIndex).toBe(0); // same video ('b') stays active

    store.getState().setActiveIndex(1); // on 'd'
    store.getState().removeFromQueue('d'); // the active video itself
    expect(store.getState().queue).toEqual(['b']);
    expect(store.getState().activeIndex).toBe(0); // clamped

    store.getState().removeFromQueue('zzz'); // unknown id — no-op
    expect(store.getState().queue).toEqual(['b']);
  });
});

describe('feedStore screenFocused (v3.1 — reels audio isolation)', () => {
  it('defaults to focused so the first activation is not swallowed', () => {
    const store = createFeedStore();
    expect(store.getState().screenFocused).toBe(true);
  });

  it('blur/focus flips the flag; VideoItem refuses to start while blurred', () => {
    const store = createFeedStore();
    store.getState().setScreenFocused(false);
    expect(store.getState().screenFocused).toBe(false);
    // This is the guard VideoItem's activation effect reads via getState():
    // while the home tab sits behind Folders/Settings no player may start.
    expect(store.getState().screenFocused).toBe(false);

    store.getState().setScreenFocused(true);
    expect(store.getState().screenFocused).toBe(true);
  });

  it('reset() restores the optimistic focused default', () => {
    const store = createFeedStore();
    store.getState().setScreenFocused(false);
    store.getState().reset();
    expect(store.getState().screenFocused).toBe(true);
  });
});
