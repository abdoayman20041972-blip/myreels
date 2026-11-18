import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchGalleryPhotos, requestPhotosAccess } from '@/services/mediaVault';
import { openSystemSettings } from '@/services/permissions';
import { Icon } from '@/ui/Icon';
import { useAccent } from '@/ui/useAccent';
import { strings } from '@/ui/strings.ar';
import { brandViolet, colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';
import type { PhotoPickAsset } from '@/services/mediaVault';

/**
 * v3.5 — the in-app gallery photo picker for the private-images vault.
 *
 * A system photo picker cannot work here: it hands out cache COPIES with no
 * MediaStore ids, so the gallery ORIGINALS could never be deleted (the whole
 * point of the vault). This picker reads MediaStore photo assets directly —
 * multi-select up to the app's 20-per-batch cap — and returns the picked
 * ASSET IDS to the parent, which runs the verified copy + original-delete
 * import with its busy bar.
 *
 * v3.6 — thumbnails render straight from each asset's OWN uris (content
 * first, file-path fallback, broken-icon last). The per-asset
 * getAssetInfoAsync loop is GONE: on the reporting device it threw for every
 * photo (all-blank tiles) and made each 60-photo page load serially slow.
 */

const PAGE_SIZE = 60;
const PICK_CAP = 20;

type ImagePickerModalProps = {
  visible: boolean;
  onClose: () => void;
  /** Selected asset ids (the import runs in the parent). */
  onConfirm: (picks: PhotoPickAsset[]) => void;
};

export function ImagePickerModal({ visible, onClose, onConfirm }: ImagePickerModalProps) {
  const insets = useSafeAreaInsets();
  const accent = useAccent();
  const [permissionState, setPermissionState] = useState<'checking' | 'denied' | 'ok'>('checking');
  const [cells, setCells] = useState<PhotoPickAsset[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const endCursorRef = useRef<string | null>(null);
  const loadingRef = useRef(false);

  const reset = useCallback(() => {
    setCells([]);
    setSelected(new Set());
    setHasMore(false);
    endCursorRef.current = null;
    loadingRef.current = false;
  }, []);

  const loadPage = useCallback(async (cursor: string | null) => {
    if (loadingRef.current) {
      return;
    }
    loadingRef.current = true;
    setLoading(true);
    try {
      // v3.6 — the page already carries each asset's addressable uris; no
      // per-asset info resolution (the call that broke on the reporting
      // device). A 60-photo page is now one query instead of 61.
      const page = await fetchGalleryPhotos(PAGE_SIZE, cursor);
      endCursorRef.current = page.endCursor;
      setHasMore(page.hasNext);
      setCells((prev) => (cursor ? [...prev, ...page.assets] : page.assets));
    } catch {
      setHasMore(false);
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, []);

  // Boot the picker each time it opens: permission check, then first page.
  useEffect(() => {
    if (!visible) {
      return;
    }
    let cancelled = false;
    reset();
    setPermissionState('checking');
    void requestPhotosAccess().then((ok) => {
      if (cancelled) {
        return;
      }
      if (!ok) {
        setPermissionState('denied');
        return;
      }
      setPermissionState('ok');
      void loadPage(null);
    });
    return () => {
      cancelled = true;
    };
  }, [visible, reset, loadPage]);

  const toggle = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        return next;
      }
      if (next.size >= PICK_CAP) {
        return prev; // cap silently; the header counter shows the limit
      }
      next.add(id);
      return next;
    });
  }, []);

  const confirm = useCallback(() => {
    if (selected.size === 0) {
      return;
    }
    const picks = cells.filter((c) => selected.has(c.id));
    onConfirm(picks);
  }, [selected, cells, onConfirm]);

  const renderCell = useCallback(
    ({ item }: { item: PhotoPickAsset }) => {
      return <PhotoCell item={item} isSelected={selected.has(item.id)} accent={accent} onPress={() => toggle(item.id)} />;
    },
    [selected, toggle, accent],
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.root, { paddingTop: insets.top + spacing.md }]}>
        <View style={styles.headerRow}>
          <Pressable
            onPress={onClose}
            style={styles.backButton}
            hitSlop={10}
            accessibilityLabel={strings.close}
          >
            <Icon name="close" size={26} color={colors.text} />
          </Pressable>
          <View style={styles.headerInfo}>
            <Text style={styles.title}>{strings.vaultPickImagesTitle}</Text>
            <Text style={styles.subtitle}>
              {selected.size > 0
                ? `${strings.selectedCountLabel}: ${selected.size} / ${PICK_CAP}`
                : strings.vaultPickImagesHint}
            </Text>
          </View>
        </View>

        {permissionState === 'checking' ? (
          <View style={styles.centerWrap}>
            <ActivityIndicator color={colors.textSecondary} />
          </View>
        ) : permissionState === 'denied' ? (
          <View style={styles.centerWrap}>
            <Icon name="images-outline" size={44} color={colors.textSecondary} />
            <Text style={styles.permissionTitle}>{strings.vaultPhotosDeniedTitle}</Text>
            <Text style={styles.permissionBody}>{strings.vaultPhotosDeniedBody}</Text>
            <Pressable style={styles.settingsButton} onPress={openSystemSettings}>
              <Text style={styles.settingsButtonText}>{strings.openSettings}</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <FlatList
              style={styles.list}
              data={cells}
              keyExtractor={(item) => item.id}
              renderItem={renderCell}
              numColumns={3}
              extraData={selected}
              onEndReached={() => {
                if (hasMore && !loadingRef.current) {
                  void loadPage(endCursorRef.current);
                }
              }}
              onEndReachedThreshold={0.5}
              ListEmptyComponent={
                loading ? undefined : (
                  <View style={styles.centerWrap}>
                    <Text style={styles.permissionBody}>{strings.vaultNoPhotos}</Text>
                  </View>
                )
              }
              ListFooterComponent={
                loading ? (
                  <View style={styles.footer}>
                    <ActivityIndicator color={colors.textSecondary} />
                  </View>
                ) : undefined
              }
            />
            <View style={[styles.confirmBar, { paddingBottom: insets.bottom + spacing.md }]}>
              <Pressable
                style={[styles.confirmButton, selected.size === 0 && styles.confirmDisabled]}
                disabled={selected.size === 0}
                onPress={confirm}
                accessibilityLabel={strings.vaultImportButton}
              >
                <Icon
                  name="download"
                  size={18}
                  color={selected.size > 0 ? colors.text : colors.textSecondary}
                />
                <Text
                  style={[styles.confirmText, selected.size === 0 && { color: colors.textSecondary }]}
                >
                  {strings.vaultImportButton} ({selected.size})
                </Text>
              </Pressable>
            </View>
          </>
        )}
      </View>
    </Modal>
  );
}

/** One picker tile: tries the content uri, falls back to the raw file path,
 *  and only then shows the broken-image placeholder. */
function PhotoCell({
  item,
  isSelected,
  accent,
  onPress,
}: {
  item: PhotoPickAsset;
  isSelected: boolean;
  accent: string;
  onPress: () => void;
}): React.JSX.Element {
  const [stage, setStage] = useState<0 | 1 | 2>(0); // 0 content, 1 file, 2 broken
  return (
    <Pressable style={styles.cell} onPress={onPress}>
      {stage < 2 && (stage === 0 || item.fileUri != null) ? (
        <Image
          source={{ uri: stage === 0 ? item.uri : (item.fileUri ?? item.uri) }}
          style={styles.cellImage}
          resizeMode="cover"
          onError={() => setStage((s) => (s === 0 && item.fileUri != null ? 1 : 2))}
        />
      ) : (
        <View style={[styles.cellImage, styles.cellBroken]}>
          <Icon name="image-outline" size={22} color={colors.textSecondary} />
        </View>
      )}
      <View
        style={[
          styles.check,
          isSelected && { borderColor: accent, backgroundColor: accent },
        ]}
      >
        {isSelected ? <Icon name="checkmark" size={16} color={colors.text} /> : null}
      </View>
    </Pressable>
  );
}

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
  list: {
    flex: 1,
  },
  cell: {
    flex: 1 / 3,
    aspectRatio: 1,
    padding: 1,
  },
  cellImage: {
    width: '100%',
    height: '100%',
    backgroundColor: colors.surface,
  },
  cellBroken: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  check: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.85)',
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerWrap: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xxl,
    gap: spacing.md,
  },
  permissionTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.lg,
    textAlign: 'center',
  },
  permissionBody: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    textAlign: 'center',
  },
  settingsButton: {
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    paddingHorizontal: spacing.xl,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.sm,
  },
  settingsButtonText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
  footer: {
    padding: spacing.lg,
  },
  confirmBar: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    backgroundColor: colors.background,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  confirmButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    // v6.7 — the confirm CTA wears the brand violet like every primary CTA.
    backgroundColor: brandViolet,
    borderRadius: radius.pill,
    minHeight: 52,
    paddingHorizontal: spacing.xl,
  },
  confirmDisabled: {
    backgroundColor: colors.elevated,
  },
  confirmText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
  },
});
