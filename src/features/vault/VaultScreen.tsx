import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import { ToastHost } from '@/ui/Toast';
import {
  deleteVaultEntry,
  exportVaultEntryToGallery,
  importDocumentsToVault,
  importPhotosToVault,
  shareVaultEntry,
  type DocumentPickAsset,
  type PhotoPickAsset,
  type VaultEntry,
} from '@/services/mediaVault';
import { useVaultStore } from '@/state/vaultStore';
import { useUiStore } from '@/state/uiStore';
import {
  decryptToDataUri,
  decryptToDisplayUri,
  migrateVaultToEncrypted,
  purgeViewerDisplayCache,
  thumbUriFor,
} from '@/services/vaultCrypto';
import { THUMB_WIDTH_PX } from '@/domain/vaultCrypto';
import {
  formatVaultBytes,
  vaultFileCategory,
  type VaultFileCategory,
  type VaultKind,
} from '@/domain/mediaVault';
import { clampIndex, prefetchIndices, restingOffset } from '@/domain/photoPager';
import { pluralizeCount } from '@/domain/arabicPlural';
import { Icon, type IconName } from '@/ui/Icon';
import { IconChip } from '@/ui/IconChip';
import { useAccent } from '@/ui/useAccent';
import { hapticSuccess } from '@/ui/haptics';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';
import { ImagePickerModal } from './ImagePickerModal';
import { ZoomableImage } from './ZoomableImage';

/**
 * v3.5 — the app-private vault screens (images / files).
 *
 * Contract with the user (both kinds):
 * - nothing here EVER shows up in the reels (the feed reads MediaStore video
 *   rows only; the vault lives in the sandbox),
 * - nothing is imported automatically — ONLY the in-screen add button fills
 *   these folders,
 * - after an import the file exists ONLY inside the app: the gallery original
 *   is deleted (verified copy first, same root-fix policy as v3.2), or — for
 *   SAF-only providers — the kept original is reported honestly.
 */

const CATEGORY_ICONS: Record<VaultFileCategory, IconName> = {
  image: 'image',
  video: 'videocam',
  audio: 'musical-notes',
  pdf: 'document-text',
  archive: 'archive',
  code: 'code-slash',
  doc: 'document',
  file: 'document-attach',
};

function formatDate(ms: number): string {
  if (!ms) {
    return '';
  }
  const d = new Date(ms);
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

function isMediaCategory(category: VaultFileCategory): boolean {
  return category === 'image' || category === 'video' || category === 'audio';
}

export function VaultScreen({ kind }: { kind: VaultKind }): React.JSX.Element {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const accent = useAccent();
  const showToast = useUiStore((s) => s.showToast);
  const entries = useVaultStore((s) => (kind === 'images' ? s.images : s.files));
  const refresh = useVaultStore((s) => s.refresh);

  const [pickerVisible, setPickerVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyProgress, setBusyProgress] = useState<{ done: number; total: number } | null>(null);
  // v6.0 — the viewer is a true horizontal PAGER opened at the tapped photo's
  // INDEX: swipe-only navigation (the old arrows are gone), neighbor cells
  // pre-decrypt through the decrypted-URI LRU so flipping feels instant, and
  // the decrypt spinner sits OUTSIDE the photo frame (the frame itself stays
  // a clean empty rounded surface while the photo unseals).
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  // v6.0 — while the CURRENT photo is zoomed the pager does not scroll (the
  // horizontal drag belongs to the photo pan, not to page flipping).
  const [viewerZoomed, setViewerZoomed] = useState(false);
  const migratedRef = useRef(false);

  // v6.1 — the pager's index is COMMITTED on the parent (single source of
  // truth): a swipe settles on exactly the adjacent photo (one page max per
  // gesture, clamped at both ends — never wraps, never skips).
  const commitViewerIndex = useCallback((next: number) => {
    setViewerIndex(next);
  }, []);

  // ---- v6.0 — the pager viewer ----
  // (declared BEFORE the prefetch effect — the effect reads window.width.)
  const window = useWindowDimensions();

  // v6.2 — fast flips: warm the DISPLAY-FILE cache for the neighbors (±1
  // first, then ±2) SEQUENTIALLY — one decrypt+downsample at a time keeps
  // the JS thread responsive and the memory peak at ONE photo, and the
  // immediate neighbors (what the next swipe lands on) are warm first.
  useEffect(() => {
    if (viewerIndex == null) {
      return;
    }
    let cancelled = false;
    void (async () => {
      for (const i of prefetchIndices(viewerIndex, entries.length)) {
        if (cancelled) {
          return;
        }
        try {
          await decryptToDisplayUri(entries[i].uri, window.width);
        } catch {
          /* a failed prefetch is not fatal — the cell shows its own error */
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerIndex, entries]);

  // Re-read the directory every time the screen gains focus (imports/deletes
  // from THIS screen also refresh, this covers pops from other screens).
  // v4.2 — the FIRST focus also seals any legacy plaintext entries with
  // AES-256-GCM (one-time migration; later focuses are a cheap no-op list).
  useFocusEffect(
    useCallback(() => {
      refresh(kind);
      if (!migratedRef.current) {
        migratedRef.current = true;
        void migrateVaultToEncrypted(kind).then((result) => {
          if (result.encrypted > 0 || result.failed > 0) {
            refresh(kind);
            if (result.encrypted > 0) {
              showToast(
                strings.vaultEncryptionDoneToast.replace('%1', String(result.encrypted)),
              );
            }
            if (result.failed > 0) {
              showToast(
                strings.vaultEncryptionFailedToast.replace('%1', String(result.failed)),
              );
            }
          }
        });
      }
    }, [refresh, kind, showToast]),
  );

  const title = kind === 'images' ? strings.vaultImagesTitle : strings.vaultFilesTitle;
  const countForms = kind === 'images' ? strings.imagesCountForms : strings.filesCountForms;

  const viewerOpen = viewerIndex != null && viewerIndex >= 0 && viewerIndex < entries.length;
  const viewer = viewerOpen ? entries[viewerIndex] : null;

  const openViewer = useCallback((index: number) => {
    setViewerZoomed(false);
    setViewerIndex(index);
  }, []);

  const closeViewer = useCallback(() => {
    setViewerIndex(null);
    setViewerZoomed(false);
    // H-04 (تقرير المرحلة 6) — closing the viewer wipes its decrypted
    // display files: the plaintext JPEGs must not sit in the cache dir
    // after the user leaves (re-opening re-decrypts — a small delay that
    // is the honest price of not leaving plaintext behind).
    purgeViewerDisplayCache();
  }, []);

  // H-04 — leaving the vault screens unmounts them: the display cache
  // dies with the screen that owned it.
  useEffect(
    () => () => {
      purgeViewerDisplayCache();
    },
    [],
  );

  const finishImport = useCallback(() => {
    setBusy(false);
    setBusyProgress(null);
    refresh(kind);
  }, [refresh, kind]);

  // ---- images flow ----

  const runImagesImport = useCallback(
    (picks: PhotoPickAsset[]) => {
      setPickerVisible(false);
      setBusy(true);
      setBusyProgress(null);
      void importPhotosToVault(picks, (done, total) => setBusyProgress({ done, total })).then(
        (outcome) => {
          finishImport();
          if (outcome.denied) {
            showToast(strings.vaultImportDeniedToast);
            return;
          }
          if (outcome.imported === 0) {
            showToast(strings.vaultImportFailedToast);
            return;
          }
          hapticSuccess();
          if (outcome.failed > 0) {
            showToast(
              strings.vaultImportPartialToast
                .replace('%1', String(outcome.imported))
                .replace('%2', String(outcome.failed)),
            );
          } else {
            showToast(strings.vaultImportDoneToast.replace('%1', String(outcome.imported)));
          }
        },
      );
    },
    [finishImport, showToast],
  );

  // ---- files flow ----

  const runFilesImport = useCallback(async () => {
    const result = await DocumentPicker.getDocumentAsync({
      multiple: true,
      copyToCacheDirectory: false,
    });
    if (result.canceled || result.assets.length === 0) {
      return;
    }
    const docs: DocumentPickAsset[] = result.assets.map((a) => ({
      uri: a.uri,
      name: a.name ?? null,
      size: a.size ?? null,
    }));
    setBusy(true);
    setBusyProgress(null);
    const outcome = await importDocumentsToVault(docs, (done, total) =>
      setBusyProgress({ done, total }),
    );
    finishImport();
    if (outcome.imported === 0) {
      showToast(strings.vaultFilesImportFailedToast);
      return;
    }
    hapticSuccess();
    if (outcome.originalsKept > 0) {
      showToast(
        strings.vaultFilesOriginalsKeptToast.replace('%1', String(outcome.imported)).replace(
          '%2',
          String(outcome.originalsKept),
        ),
      );
    } else {
      showToast(strings.vaultFilesImportDoneToast.replace('%1', String(outcome.imported)));
    }
  }, [finishImport, showToast]);

  const onAdd = useCallback(() => {
    if (kind === 'images') {
      setPickerVisible(true);
    } else {
      void runFilesImport();
    }
  }, [kind, runFilesImport]);

  // ---- shared entry actions ----

  const confirmDelete = useCallback(
    (entry: VaultEntry) => {
      Alert.alert(strings.vaultDeleteConfirmTitle, entry.filename, [
        { text: strings.cancel, style: 'cancel' },
        {
          text: strings.delete,
          style: 'destructive',
          onPress: () => {
            const removed = deleteVaultEntry(entry.uri);
            refresh(kind);
            // v6.0 — keep the viewer open on the nearest surviving photo
            // (clamped), close it when the vault emptied.
            setViewerIndex((current) => {
              if (current == null) {
                return null;
              }
              const remaining = entries.length - 1;
              if (remaining <= 0) {
                return null;
              }
              return Math.min(current, remaining - 1);
            });
            showToast(removed ? strings.vaultDeleteDoneToast : strings.vaultDeleteFailedToast);
          },
        },
      ]);
    },
    [refresh, kind, showToast, entries.length],
  );

  // H-15 (تقرير المرحلة 6) — «إرجاع إلى المعرض» now asks MOVE vs COPY.
  // The old flow silently kept the encrypted copy in the vault after the
  // gallery export — a duplicate the user never asked for. The explicit
  // choice is the safest+clearest option (nothing is destroyed without
  // consent; a copy-only intent stays one tap away).
  const runExport = useCallback(
    (entry: VaultEntry, remove: boolean) => {
      setBusy(true);
      void exportVaultEntryToGallery(entry.uri)
        .then((ok) => {
          setBusy(false);
          if (!ok) {
            showToast(strings.vaultExportFailedToast);
            return;
          }
          if (!remove) {
            showToast(strings.vaultExportCopyDoneToast);
            return;
          }
          // Move: the gallery copy is confirmed — the vault entry goes.
          // (deleteVaultEntry only after a `true` export, never before.)
          const removed = deleteVaultEntry(entry.uri);
          refresh(kind);
          // Keep the viewer on the nearest surviving photo (like delete).
          setViewerIndex((current) => {
            if (current == null) {
              return null;
            }
            const remaining = entries.length - 1;
            if (remaining <= 0) {
              return null;
            }
            return Math.min(current, remaining - 1);
          });
          // Honest fallback: if the vault removal itself failed the file
          // exists in BOTH places — that is the copy outcome, so say so.
          showToast(removed ? strings.vaultExportDoneToast : strings.vaultExportCopyDoneToast);
        })
        .catch(() => {
          setBusy(false);
          showToast(strings.vaultExportFailedToast);
        });
    },
    [refresh, kind, showToast, entries.length],
  );

  const exportEntry = useCallback(
    (entry: VaultEntry) => {
      Alert.alert(strings.vaultExportAskTitle, entry.filename, [
        { text: strings.cancel, style: 'cancel' },
        { text: strings.vaultExportCopyBtn, onPress: () => runExport(entry, false) },
        { text: strings.vaultExportMoveBtn, onPress: () => runExport(entry, true) },
      ]);
    },
    [runExport],
  );

  const openFileActions = useCallback(
    (entry: VaultEntry) => {
      const category = vaultFileCategory(entry.filename);
      type AlertButton = {
        text: string;
        style?: 'cancel' | 'destructive';
        onPress: () => void;
      };
      const buttons: AlertButton[] = [
        {
          text: strings.vaultOpenAction,
          onPress: () => {
            void shareVaultEntry(entry.uri).then((ok) => {
              if (!ok) {
                showToast(strings.shareFailedToast);
              }
            });
          },
        },
      ];
      if (isMediaCategory(category)) {
        buttons.push({
          text: strings.vaultExportAction,
          onPress: () => exportEntry(entry),
        });
      }
      buttons.push(
        { text: strings.delete, style: 'destructive', onPress: () => confirmDelete(entry) },
        { text: strings.cancel, style: 'cancel', onPress: () => {} },
      );
      Alert.alert(entry.filename, `${formatVaultBytes(entry.sizeBytes)} · ${formatDate(entry.addedAtMs)}`, buttons);
    },
    [confirmDelete, exportEntry, showToast],
  );

  // ---- grids ----

  const renderImageCell = useCallback(
    ({ item, index }: { item: VaultEntry; index: number }) => (
      <Pressable
        style={styles.imageCell}
        onPress={() => openViewer(index)}
        onLongPress={() => confirmDelete(item)}
        accessibilityRole="button"
        accessibilityLabel={item.filename}
      >
        <VaultThumb entry={item} />
      </Pressable>
    ),
    [confirmDelete, openViewer],
  );

  const renderFileRow = useCallback(
    ({ item }: { item: VaultEntry }) => {
      const category = vaultFileCategory(item.filename);
      const iconName = CATEGORY_ICONS[category];
      return (
        <Pressable
          style={({ pressed }) => [styles.fileRow, pressed && styles.fileRowPressed]}
          onPress={() => openFileActions(item)}
        >
          {/* v6.8.2 — the shared IconChip (was a hand-drawn circle); the
              chip's shape now follows «شكل خلفيات الأيقونات». */}
          <IconChip name={iconName} size={22} side={44} tint={accent} />
          <View style={styles.fileInfo}>
            <Text style={styles.fileName} numberOfLines={2}>
              {item.filename}
            </Text>
            <Text style={styles.fileMeta}>
              {formatVaultBytes(item.sizeBytes)}
              {item.addedAtMs ? ` · ${formatDate(item.addedAtMs)}` : ''}
            </Text>
          </View>
          {/* v6.6 — RTL: the file row's entry chevron points LEFT (‹) — the
              direction a tap deepens into — mirroring SettingRow. */}
          <Icon name="chevron-back" size={18} color={colors.textSecondary} />
        </Pressable>
      );
    },
    [openFileActions, accent],
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.md }]}>
      <View style={styles.headerRow}>
        <Pressable
          onPress={() => router.back()}
          style={styles.backButton}
          hitSlop={10}
          accessibilityLabel={strings.back}
        >
          {/* v6.6 — RTL back chevron points RIGHT (›). */}
          <Icon name="chevron-forward" size={28} color={colors.text} />
        </Pressable>
        <View style={styles.headerInfo}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          <Text style={styles.subtitle}>
            {entries.length > 0
              ? `${pluralizeCount(entries.length, countForms)} · ${strings.vaultSubtitlePrivate}`
              : strings.vaultSubtitlePrivate}
          </Text>
        </View>
        <Pressable
          onPress={onAdd}
          style={styles.addButton}
          hitSlop={10}
          accessibilityLabel={kind === 'images' ? strings.vaultAddImages : strings.vaultAddFiles}
        >
          <Icon name="add" size={30} color={accent} />
        </Pressable>
      </View>

      {entries.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Icon
            name={kind === 'images' ? 'images-outline' : 'folder-open-outline'}
            size={48}
            color={colors.textSecondary}
          />
          <Text style={styles.emptyTitle}>
            {kind === 'images' ? strings.vaultImagesEmptyTitle : strings.vaultFilesEmptyTitle}
          </Text>
          <Text style={styles.emptyBody}>
            {kind === 'images' ? strings.vaultImagesEmptyBody : strings.vaultFilesEmptyBody}
          </Text>
          <Pressable style={styles.emptyButton} onPress={onAdd}>
            <Icon name="add" size={18} color={colors.text} />
            <Text style={styles.emptyButtonText}>
              {kind === 'images' ? strings.vaultAddImages : strings.vaultAddFiles}
            </Text>
          </Pressable>
        </View>
      ) : kind === 'images' ? (
        <FlatList
          style={styles.grid}
          data={entries}
          keyExtractor={(item) => item.uri}
          renderItem={renderImageCell}
          numColumns={3}
          contentContainerStyle={styles.gridContent}
          // v5.6 — a vault of hundreds of photos used to fire ~30 AES
          // decrypts the moment the screen opened (FlatList defaults);
          // the tighter window keeps the burst small and the open snappy.
          initialNumToRender={9}
          maxToRenderPerBatch={6}
          windowSize={5}
        />
      ) : (
        <FlatList
          style={styles.grid}
          data={entries}
          keyExtractor={(item) => item.uri}
          renderItem={renderFileRow}
          contentContainerStyle={styles.listContent}
        />
      )}

      {/* Fullscreen image viewer (private images). v4.2 — the photo is
          decrypted straight to an in-memory data URI; plaintext never hits
          the disk. v6.1 — DETERMINISTIC swipe pager (Android's pagingEnabled
          ScrollView skips pages on fast flings — reported by the user): a
          custom pan settles on EXACTLY the adjacent photo, never past the
          first/last one; neighbors ±2 pre-decrypt through the LRU so flips
          are instant; the decrypt spinner stays OUTSIDE the photo frame; and
          the pager freezes while the current photo is zoomed. The Modal
          carries its own GestureHandlerRootView — RNGH gestures are dead
          inside a native Modal without one. */}
      <Modal visible={viewerOpen} transparent animationType="fade" onRequestClose={closeViewer}>
        <GestureHandlerRootView style={styles.viewerRoot}>
          {viewerOpen && viewerIndex != null ? (
            <PhotoPager
              entries={entries}
              index={viewerIndex}
              onCommitIndex={commitViewerIndex}
              width={window.width}
              zoomed={viewerZoomed}
              renderCell={(i, isActive) => (
                <VaultViewerCell
                  entry={entries[i]}
                  isActive={isActive}
                  width={window.width}
                  onZoomChange={setViewerZoomed}
                />
              )}
            />
          ) : null}
          {viewer && entries.length > 1 && !viewerZoomed ? (
            <View style={[styles.viewerCounter, { top: insets.top + spacing.md }]} pointerEvents="none">
              <Text style={styles.viewerCounterText}>
                {viewerIndex! + 1} / {entries.length}
              </Text>
            </View>
          ) : null}
          <Pressable
            style={[styles.viewerClose, { top: insets.top + spacing.md }]}
            onPress={closeViewer}
            accessibilityRole="button"
            accessibilityLabel={strings.close}
          >
            <Icon name="close" size={26} color={colors.text} />
          </Pressable>
          {viewer && !viewerZoomed ? (
            <View style={[styles.viewerActions, { bottom: insets.bottom + spacing.lg }]}>
              <Pressable
                style={styles.viewerButton}
                onPress={() => exportEntry(viewer)}
                accessibilityRole="button"
              >
                <Icon name="share-social" size={20} color={colors.text} />
                <Text style={styles.viewerButtonText}>{strings.vaultExportAction}</Text>
              </Pressable>
              <Pressable
                style={[styles.viewerButton, styles.viewerButtonDestructive]}
                onPress={() => confirmDelete(viewer)}
                accessibilityRole="button"
              >
                <Icon name="trash-outline" size={20} color={colors.text} />
                <Text style={styles.viewerButtonText}>{strings.delete}</Text>
              </Pressable>
            </View>
          ) : null}
          {/* Deep-audit P1-2 — Android draws this fullscreen Modal in its OWN
              system window above the app window, so the export/delete toasts
              fired from these buttons used to render BEHIND the viewer.
              ToastHost layers itself: this (newest) mount paints, the root
              one yields. */}
          <ToastHost />
        </GestureHandlerRootView>
      </Modal>

      {/* The in-app gallery picker (images only). */}
      {kind === 'images' ? (
        <ImagePickerModal
          visible={pickerVisible}
          onClose={() => setPickerVisible(false)}
          onConfirm={runImagesImport}
        />
      ) : null}

      {/* Import busy bar. */}
      {busy ? (
        <View style={styles.busyBar} pointerEvents="auto">
          <ActivityIndicator size="small" color={colors.textSecondary} />
          <Text style={styles.busyText}>
            {busyProgress
              ? `${strings.vaultBusyImporting} — ${busyProgress.done} / ${busyProgress.total}`
              : strings.vaultBusyImporting}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** v4.2 — grid cell for an (encrypted) photo: decrypts the small
 *  .thumb.mrlc sibling to an in-memory data URI; falls back to decrypting
 *  the full photo when the thumbnail is missing (legacy/failed render). */
function VaultThumb({ entry }: { entry: VaultEntry }): React.JSX.Element {
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setUri(null);
    setFailed(false);
    decryptToDataUri(thumbUriFor(entry.uri))
      .catch(() => decryptToDisplayUri(entry.uri, THUMB_WIDTH_PX))
      .then((data) => {
        if (!cancelled) {
          setUri(data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [entry.uri]);

  if (failed) {
    return (
      <View style={styles.imageThumb}>
        <Icon name="alert-circle-outline" size={22} color={colors.textSecondary} />
      </View>
    );
  }
  if (!uri) {
    return (
      <View style={[styles.imageThumb, styles.thumbLoading]}>
        <ActivityIndicator size="small" color={colors.textSecondary} />
      </View>
    );
  }
  return <Image source={{ uri }} style={styles.imageThumb} resizeMode="cover" />;
}

/** v6.0 — one pager cell: decrypts its photo (via the shared LRU) and owns
 * its zoom surface. While decrypting, the frame stays a CLEAN empty rounded
 * surface and a small spinner sits BELOW it — outside the photo frame, as
 * requested. Only the ACTIVE cell reports zoom state to the pager (the
 * neighbors are pre-decrypt dummies until they become active). */
function VaultViewerCell({
  entry,
  isActive,
  width,
  onZoomChange,
}: {
  entry: VaultEntry;
  isActive: boolean;
  width: number;
  onZoomChange: (zoomed: boolean) => void;
}): React.JSX.Element {
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setUri(null);
    setFailed(false);
    decryptToDisplayUri(entry.uri, width)
      .then((data) => {
        if (!cancelled) {
          setUri(data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          // Deep-audit P0-4 — a corrupted/unreadable entry must SHOW its
          // failure: the old catch just cleared the uri, so the spinner
          // below spun forever with no explanation.
          setFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [entry.uri, width]);

  return (
    <View style={[styles.viewerCell, { width }]}>
      <View style={styles.viewerFrame}>
        {uri ? (
          <ZoomableImage
            uri={uri}
            photoKey={entry.uri}
            onZoomChange={isActive ? onZoomChange : undefined}
          />
        ) : (
          <View style={styles.viewerFrameEmpty} />
        )}
      </View>
      {/* The decrypt indicator — OUTSIDE the photo frame (below it). A
          failed decrypt replaces the spinner with an explicit error mark. */}
      <View style={styles.viewerLoadingRow} pointerEvents="none">
        {failed ? (
          <>
            <Icon name="alert-circle-outline" size={18} color={colors.textSecondary} />
            <Text style={styles.viewerErrorText}>{strings.vaultDecryptFailed}</Text>
          </>
        ) : uri ? null : (
          <ActivityIndicator size="small" color={colors.textSecondary} />
        )}
      </View>
    </View>
  );
}

/** v6.1 — DETERMINISTIC horizontal photo pager. v6.4 — RTL + UI-THREAD.
 *
 * Why not FlatList+pagingEnabled: Android's paged ScrollView lets a fast
 * fling cross several pages at once, which is exactly what the user saw
 * («لا ينتقل للصورة اللي جنبها فقط بل بيعديها»). This pager owns the
 * physics instead:
 *
 * - the finger drags the strip 1:1 (rubber-band damp beyond the edges),
 * - on release it settles on AT MOST the adjacent page in the swipe's own
 *   direction (pure math in domain/photoPager — unit-tested),
 * - it never advances past the first/last photo — an edge swipe springs
 *   back (no wrap-around),
 * - only [index-1 .. index+1] cells are mounted; the ±2 neighbors are
 *   pre-decrypted into the LRU by the parent, so mounts are instant,
 * - while the current photo is ZOOMED the pan is disabled so the photo's
 *   own pan/pinch keeps the gesture (the strip can't be dragged away from
 *   under an enlarged photo).
 *
 * v6.4 — TWO upgrades from the user's feedback («زيادة سلاسة التنقل + جعل
 * السحب ناحية اليمين لا اليسار»):
 *
 * 1. RTL READING ORDER: the strip is MIRRORED — photo #0 sits on the RIGHT,
 *    the next photo to its LEFT — so swiping RIGHT advances and swiping LEFT
 *    goes back, the direction Arabic readers expect (restingOffset/
 *    physicalSlot in domain/photoPager).
 *
 * 2. UI-THREAD SMOOTHNESS: the v6.2 build ran every pan callback on the JS
 *    thread (.runOnJS(true)) — on a weak phone each finger-follow frame
 *    crossed the bridge and the 1:1 drag visibly stuttered. The math is now
 *    INLINED inside the worklet callbacks (calling the imported domain
 *    helpers is what crashed v6.1 — "Remote Function" — so the damp and
 *    decision math live verbatim in the worklet bodies, kept in sync with
 *    the unit-tested domain versions), and ONLY the final page commit hops
 *    to JS (runOnJS, once per swipe). The drag now tracks the finger at the
 *    display's frame rate.
 */
function PhotoPager({
  entries,
  index,
  onCommitIndex,
  width,
  zoomed,
  renderCell,
}: {
  entries: VaultEntry[];
  index: number;
  onCommitIndex: (next: number) => void;
  width: number;
  zoomed: boolean;
  renderCell: (index: number, isActive: boolean) => React.JSX.Element;
}): React.JSX.Element {
  const count = entries.length;
  const safeIndex = clampIndex(index, count);
  // v6.4 — RTL: the resting offset of page i is -(count-1-i) * width.
  const offsetX = useSharedValue(restingOffset(safeIndex, width, count, true));
  const startX = useSharedValue(0);
  const indexSv = useSharedValue(safeIndex);
  // v6.5 — the commit trampoline reads the ref at CALL time (JS thread,
  // after the swipe) — never during render. The worklet calls
  // `runOnJS(trampoline)` AT THE CALL SITE — the pattern the app's
  // PowerGestureLayer has run in production since v4.0. The v6.4 build
  // instead hoisted `const commit = runOnJS(trampoline)` into the worklet's
  // closure; that hoisted-remote capture is the prime suspect of the
  // «التنقل بين الصور يعمل crash» report this pass fixes.
  const commitRef = useRef(onCommitIndex);
  useEffect(() => {
    commitRef.current = onCommitIndex;
  }, [onCommitIndex]);
  const commitTrampoline = useCallback((next: number) => {
    commitRef.current(next);
  }, []);

  // Keep the shared index in sync with the committed React state (taps,
  // deletes while the viewer is open).
  useEffect(() => {
    indexSv.value = safeIndex;
    // Re-anchor the strip when the index moved OUTSIDE a gesture (delete,
    // clamp) — a spring, so it also settles any interrupted animation.
    offsetX.value = withSpring(restingOffset(safeIndex, width, count, true), SPRING);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeIndex, width, count]);

  // v6.5 — the gesture is MEMOIZED (rebuilt only when its captured inputs
  // change), matching the PowerGestureLayer pattern. The v6.4 build created
  // a fresh Gesture.Pan() on EVERY render — re-attaching handlers underneath
  // an in-flight gesture, another crash surface. `zoomed` only flips
  // `.enabled`; rebuilding on it is cheap and rare.
  //
  // eslint immutability/refs: assigning sharedValue.value and calling
  // runOnJS(...) INSIDE worklet callbacks is the documented reanimated +
  // RNGH pattern (the same idioms PowerGestureLayer ships since v4.0); the
  // react-compiler heuristics can't see worklet boundaries and flag them.
  /* eslint-disable react-hooks/immutability, react-hooks/refs -- worklet bodies (reanimated idioms) */
  const panBase = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-14, 14])
        .failOffsetY([-22, 22])
        .minDistance(10)
    .onBegin(() => {
      'worklet';
      startX.value = offsetX.value;
    })
    .onUpdate((e) => {
      'worklet';
      // Follow the finger 1:1, damped past the physical edges (rubber band).
      // Inlined from domain/photoPager.dampOffset — an imported plain
      // function is a Remote Function inside a worklet (the v6.1 crash).
      // Plain numbers only; NO captured objects.
      const raw = startX.value + e.translationX;
      const max = 0; // resting offset of the LEFTMOST physical slot
      const min = -(count - 1) * width; // resting offset of the RIGHTMOST slot
      let damped = raw;
      if (raw > max) {
        damped = max + (raw - max) * 0.32;
      } else if (raw < min) {
        damped = min + (raw - min) * 0.32;
      }
      offsetX.value = damped;
    })
    .onEnd((e) => {
      'worklet';
      // Inlined from domain/photoPager.pagerTarget(index, dx, vx, w, count,
      // rtl = true) — drag RIGHT (positive dx) advances to the NEXT photo.
      const COMMIT_RATIO = 0.25;
      const FLING = 550;
      const current = indexSv.value;
      let step = 0;
      if (e.translationX > 0 || e.velocityX > FLING) {
        step = 1;
      } else if (e.translationX < 0 || e.velocityX < -FLING) {
        step = -1;
      }
      const committed =
        Math.abs(e.translationX) > width * COMMIT_RATIO ||
        Math.abs(e.velocityX) > FLING;
      let target = current;
      let changed = false;
      if (committed && step !== 0) {
        const t = current + step;
        if (t >= 0 && t <= count - 1) {
          target = t;
          changed = true;
        }
      }
      // v6.4 — RTL resting offset: -(count - 1 - target) * width. v6.5 —
      // the spring config is an INLINE literal: captured config objects in
      // worklets are one more remote-capture risk this crash fix drops.
      offsetX.value = withSpring(-(count - 1 - target) * width, {
        damping: 30,
        stiffness: 380,
        mass: 1,
        overshootClamping: true,
      });
      if (changed) {
        indexSv.value = target;
        // v6.5 — the PROVEN hop: runOnJS AT THE CALL SITE inside the
        // worklet (the PowerGestureLayer pattern), never a hoisted remote.
        runOnJS(commitTrampoline)(target);
      }
    })
    .onFinalize((_e, success) => {
      'worklet';
      // A cancelled/interrupted gesture (not a completed one) springs back
      // to the current page — never leaves the strip between pages.
      if (!success) {
        offsetX.value = withSpring(-(count - 1 - indexSv.value) * width, {
          damping: 30,
          stiffness: 380,
          mass: 1,
          overshootClamping: true,
        });
      }
    }),
    [count, width, commitTrampoline, offsetX, startX, indexSv],
  );
  /* eslint-enable react-hooks/immutability, react-hooks/refs */
  const pan = panBase.enabled(!zoomed);

  const stripStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offsetX.value }],
  }));

  // Mount only [index-1 .. index+1] — the ±2 ring is already decrypted in
  // the LRU by the parent's prefetch effect, so flipping mounts instantly.
  // v6.4 — RTL: the cells are positioned by their MIRRORED physical slot.
  const first = Math.max(0, safeIndex - 1);
  const last = Math.min(count - 1, safeIndex + 1);
  const cells: React.JSX.Element[] = [];
  for (let i = first; i <= last; i += 1) {
    cells.push(
      <View
        key={entries[i].uri}
        style={[styles.viewerCellLayer, { left: (count - 1 - i) * width, width }]}
      >
        {renderCell(i, i === safeIndex)}
      </View>,
    );
  }

  return (
    <GestureDetector gesture={pan}>
      <View style={styles.viewerPager}>
        <Animated.View style={[styles.viewerStrip, stripStyle]}>{cells}</Animated.View>
      </View>
    </GestureDetector>
  );
}

/** v6.1 — settle spring: snappy like the system gallery, no bounce. */
const SPRING = {
  damping: 30,
  stiffness: 380,
  mass: 1,
  overshootClamping: true,
  restDisplacementThreshold: 0.01,
  restSpeedThreshold: 0.01,
} as const;

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  backButton: {
    width: hitTarget,
    height: hitTarget,
    // v6.8.2 — marginLeft → marginStart (direction-correct optical nudge).
    marginStart: -spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerInfo: {
    flex: 1,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xl,
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
  },
  addButton: {
    width: hitTarget,
    height: hitTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: {
    flex: 1,
  },
  gridContent: {
    padding: spacing.sm,
    paddingBottom: spacing.xxl,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  imageCell: {
    flex: 1 / 3,
    aspectRatio: 1,
    padding: 1,
  },
  imageThumb: {
    width: '100%',
    height: '100%',
    backgroundColor: colors.surface,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbLoading: {
    backgroundColor: colors.elevated,
  },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  fileRowPressed: {
    backgroundColor: colors.elevated,
  },
  fileInfo: {
    flex: 1,
  },
  fileName: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
    includeFontPadding: false,
  },
  fileMeta: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    marginTop: 2,
    direction: 'ltr', // sizes/dates must not reflow under the RTL locale
  },
  emptyWrap: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xxl,
    gap: spacing.md,
  },
  emptyTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.lg,
    textAlign: 'center',
  },
  emptyBody: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    textAlign: 'center',
    // v6.8.2 — pinned 22 → relative 1.5× the font size.
    lineHeight: fontSizes.md * 1.5,
  },
  emptyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.elevated,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.xl,
    minHeight: 48,
    marginTop: spacing.sm,
  },
  emptyButtonText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
  viewerRoot: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.97)',
  },
  /** v6.1 — the deterministic swipe pager's outer viewport. */
  viewerPager: {
    flex: 1,
    // Media pagers keep LTR page order even under the Arabic locale — the
    // system gallery behaves the same way; `left` stays physical.
    direction: 'ltr',
  },
  /** v6.1 — the moving strip of pages (translated by the pan/spring). */
  viewerStrip: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
  /** v6.1 — one absolutely-positioned page slot inside the strip. */
  viewerCellLayer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
  },
  viewerCell: {
    flex: 1,
  },
  /** v6.0 — the photo's rounded frame; while the photo unseals it stays a
   *  clean dark surface (the spinner lives BELOW, outside the frame). */
  viewerFrame: {
    flex: 1,
    marginHorizontal: spacing.md,
    marginTop: spacing.xl + 28,
    marginBottom: spacing.xs,
    borderRadius: radius.card,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.045)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.10)',
  },
  viewerFrameEmpty: {
    flex: 1,
  },
  /** v6.0 — the decrypt spinner row, OUTSIDE the frame (below it). Row
   *  layout: the P0-4 failure state pairs its icon with a caption. */
  viewerLoadingRow: {
    height: 30,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  /** Deep-audit P0-4 — the decrypt-failure caption under a dead frame. */
  viewerErrorText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    marginStart: spacing.sm,
  },
  /** v5.6 — position chip "3 / 12" (digits stay LTR under the RTL locale). */
  viewerCounter: {
    position: 'absolute',
    alignSelf: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  viewerCounterText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    direction: 'ltr',
  },
  viewerImage: {
    flex: 1,
  },
  viewerClose: {
    position: 'absolute',
    right: spacing.md,
    width: hitTarget,
    height: hitTarget,
    borderRadius: 24,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerActions: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.md,
  },
  viewerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: 'rgba(28,28,31,0.92)',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.xl,
    minHeight: 48,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  viewerButtonDestructive: {
    backgroundColor: 'rgba(255,59,92,0.25)',
    borderColor: 'rgba(255,59,92,0.5)',
  },
  viewerButtonText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
  busyBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.elevated,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.lg,
  },
  busyText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
});
