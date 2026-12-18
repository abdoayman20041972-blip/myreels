import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/ui/Icon';
import { IconChip } from '@/ui/IconChip';
import { strings } from '@/ui/strings.ar';
import { useUiStore } from '@/state/uiStore';
import { useUserFoldersStore, useVisibleUserFolders } from '@/state/userFoldersStore';
import { useFolderOverridesStore } from '@/state/folderOverridesStore';
import { computeFolderCounts, useLibraryStore } from '@/state/libraryStore';
import { folderDisplayName, orderFolders } from '@/domain/folderOverrides';
import { disambiguateFolderNames } from '@/domain/folderNames';
import { FolderMetaSheet } from '@/features/folders/FolderMetaSheet';
import { openDatabase } from '@/data/db';
import { countVideoRowsPerFolder, deleteEmptyFolder } from '@/data/foldersRepo';
import { appAlert } from '@/ui/appDialog';
import { isUserFolderNameTaken, sanitizeUserFolderName } from '@/domain/userFolders';
import { useAccent } from '@/ui/useAccent';
import { colors, fontSizes, fonts, hitTarget, radius, softShadow, spacing } from '@/ui/theme';

/**
 * 8.0.4 — «ترتيب المجلدات»: the user's own folders in their saved order. Each
 * row has a three-dots menu: rename (the existing rename sheet) and move
 * up / down. Touches user folders only: no videos, files or encryption.
 *
 * 8.2.0 — a second section, «مجلدات الجهاز»: the gallery albums the sync
 * builds. Same menu (rename / move up / move down), stored as settings keys
 * keyed by album id (data/folderOverrideRepo), because the sync re-derives
 * every display_name on each scan and would wipe a name kept in `folders`.
 * Both are display-only: a video's folder never changes.
 */
export default function FolderOrderScreen(): React.JSX.Element {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const accent = useAccent();
  const showToast = useUiStore((s) => s.showToast);
  const folders = useVisibleUserFolders();
  const [renameId, setRenameId] = useState<string | null>(null);

  const renameFolder = folders.find((f) => f.id === renameId) ?? null;

  // 8.2.0 — «مجلدات الجهاز». The default order here is alphabetical (the
  // grid keeps its unseen-first sort until he actually saves an order).
  const libraryFolders = useLibraryStore((s) => s.folders);
  const deviceNames = useFolderOverridesStore((s) => s.names);
  const deviceOrder = useFolderOverridesStore((s) => s.order);
  const [deviceRenameId, setDeviceRenameId] = useState<string | null>(null);
  // 8.3.5 — every folder row that owns NO video at all is deletable; one that
  // only owns hidden/private videos keeps its row and is simply not shown.
  const [rowCounts, setRowCounts] = useState<Record<string, number> | null>(null);
  const [lastRemoved, setLastRemoved] = useState<number | null>(null);
  const [removing, setRemoving] = useState(false);

  const loadRowCounts = useCallback(() => {
    void openDatabase()
      .then((db) => countVideoRowsPerFolder(db))
      .then(setRowCounts)
      .catch(() => setRowCounts(null));
  }, []);

  useEffect(() => {
    loadRowCounts();
  }, [loadRowCounts]);

  // 8.3.4 — the rename sheet must open with the folder's OWN name, never the
  // display-only disambiguated label: confirming that label would save the
  // «· WhatsApp Video» suffix as a custom name the user never typed.
  const deviceBaseNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of libraryFolders.values()) {
      map.set(f.id, folderDisplayName(f.id, f.display_name, deviceNames));
    }
    return map;
  }, [libraryFolders, deviceNames]);

  const deviceFolders = useMemo(() => {
    const list = Array.from(libraryFolders.values())
      .map((f) => ({
        id: f.id,
        name: folderDisplayName(f.id, f.display_name, deviceNames),
        albumTitle: f.album_title,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    // 8.3.4 — WhatsApp and Telegram each keep several albums that the alias
    // table labels identically; the label is told apart here, at display time.
    return disambiguateFolderNames(orderFolders(list, deviceOrder));
  }, [libraryFolders, deviceNames, deviceOrder]);

  // 8.3.4 — the ordering screen lists every album row that exists, including
  // ones the grid hides because they own no visible video. They are not
  // deleted (a stale row can be the only trace of an old album) and any custom
  // name is kept: they are just moved into their own section so the list the
  // user actually browses is not padded with them.
  const videos = useLibraryStore((s) => s.videos);
  const deviceCounts = useMemo(() => computeFolderCounts(videos), [videos]);
  const deviceWithVideos = useMemo(
    () => deviceFolders.filter((f) => (deviceCounts[f.id]?.total ?? 0) > 0),
    [deviceFolders, deviceCounts],
  );

  const removeEmptyFolders = useCallback(
    (targets: readonly { id: string; name: string }[]) => {
      if (targets.length === 0) {
        return;
      }
      appAlert(
        strings.folderDeleteEmptyTitle,
        strings.folderDeleteEmptyBody(targets.length),
        [
          { text: strings.cancel, style: 'cancel' },
          {
            text: strings.folderDeleteEmptyConfirm,
            style: 'destructive',
            onPress: () => {
              void (async () => {
                setRemoving(true);
                let removed = 0;
                try {
                  const db = await openDatabase();
                  for (const target of targets) {
                    if (await deleteEmptyFolder(db, target.id)) {
                      removed += 1;
                    }
                  }
                  if (removed > 0) {
                    // Drop the rows from the in-memory map too, so the screen
                    // (and the grid) stop drawing them at once.
                    const gone = new Set(targets.map((t) => t.id));
                    const kept = new Map(
                      Array.from(useLibraryStore.getState().folders.entries()).filter(
                        ([id]) => !gone.has(id),
                      ),
                    );
                    useLibraryStore.setState({ folders: kept });
                  }
                } catch {
                  showToast(strings.folderSaveFailed);
                }
                setRemoving(false);
                setLastRemoved(removed);
                showToast(strings.folderDeleteEmptyToast(removed));
                loadRowCounts();
              })();
            },
          },
        ],
      );
    },
    [loadRowCounts, showToast],
  );
  // 8.3.5 — three groups, not two:
  //  - shown: owns at least one VISIBLE video (the grid's own rule);
  //  - empty: owns no video row at all -> its row may be deleted;
  //  - hiddenOnly: owns videos, but all of them hidden/private -> never shown
  //    here (it is a system album) and never deleted.
  const deviceEmpty = useMemo(
    () =>
      deviceFolders.filter(
        (f) => (deviceCounts[f.id]?.total ?? 0) === 0 && (rowCounts?.[f.id] ?? 0) === 0,
      ),
    [deviceFolders, deviceCounts, rowCounts],
  );

  const deviceRenameFolder = deviceFolders.find((f) => f.id === deviceRenameId) ?? null;

  const moveDevice = useCallback(
    (id: string, direction: 'up' | 'down') => {
      // Move inside the section the row is drawn in: swapping a row with a
      // folder from the other section changes the saved order with no visible
      // effect.
      const section = deviceWithVideos.some((f) => f.id === id)
        ? deviceWithVideos
        : deviceEmpty;
      void useFolderOverridesStore
        .getState()
        .moveFolder(
          id,
          direction,
          section.map((f) => f.id),
        )
        .then((ok) => {
          if (!ok) {
            showToast(strings.folderSaveFailed);
          }
        });
    },
    [deviceEmpty, deviceWithVideos, showToast],
  );

  const move = useCallback((id: string, direction: 'up' | 'down') => {
    void useUserFoldersStore
      .getState()
      .moveUserFolder(id, direction)
      .then((ok) => {
        if (!ok) {
          showToast(strings.folderSaveFailed);
        }
      });
  }, [showToast]);

  /**
   * 8.3.5 — the row's actions are VISIBLE controls instead of a three-dots
   * menu: up, down, rename. Each has a real touch target, the up arrow is
   * disabled on the first row of its section and down on the last.
   */
  const rowActions = (
    id: string,
    name: string,
    index: number,
    total: number,
    onMove: (id: string, direction: 'up' | 'down') => void,
    onRename: (id: string) => void,
    prefix: string,
  ): React.JSX.Element => (
    <View style={styles.actions}>
      <Pressable
        onPress={() => onMove(id, 'up')}
        disabled={index <= 0}
        style={[styles.iconButton, index <= 0 && styles.menuDisabled]}
        accessibilityRole="button"
        accessibilityLabel={`${strings.folderMoveUp}: ${name}`}
        accessibilityState={{ disabled: index <= 0 }}
        testID={`${prefix}-up-${id}`}
      >
        <Icon name="chevron-up" size={20} color={colors.text} />
      </Pressable>
      <Pressable
        onPress={() => onMove(id, 'down')}
        disabled={index >= total - 1}
        style={[styles.iconButton, index >= total - 1 && styles.menuDisabled]}
        accessibilityRole="button"
        accessibilityLabel={`${strings.folderMoveDown}: ${name}`}
        accessibilityState={{ disabled: index >= total - 1 }}
        testID={`${prefix}-down-${id}`}
      >
        <Icon name="chevron-down" size={20} color={colors.text} />
      </Pressable>
      <Pressable
        onPress={() => onRename(id)}
        style={styles.iconButton}
        accessibilityRole="button"
        accessibilityLabel={`${strings.renameFolder}: ${name}`}
        testID={`${prefix}-rename-${id}`}
      >
        <Icon name="create-outline" size={20} color={colors.text} />
      </Pressable>
    </View>
  );

  const deviceRow = (
    f: { id: string; name: string },
    index: number,
    total: number,
  ): React.JSX.Element => (
    <View key={f.id} style={styles.row} testID={`device-folder-row-${f.id}`}>
      <IconChip name="folder" size={20} side={40} tint={accent} />
      <Text style={styles.name} numberOfLines={1}>
        {f.name}
      </Text>
      {rowActions(
        f.id,
        f.name,
        index,
        total,
        moveDevice,
        setDeviceRenameId,
        'device-folder',
      )}
    </View>
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={styles.back}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={strings.backToSettings}
        >
          <Icon name="chevron-forward" size={26} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>{strings.folderOrderTitle}</Text>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {folders.length === 0 ? (
          <Text style={styles.note}>{strings.folderOrderEmpty}</Text>
        ) : (
          <>
            <Text style={styles.note}>{strings.folderOrderNote}</Text>
            <View style={styles.card}>
              {folders.map((f) => (
                <View key={f.id} style={styles.row} testID={`folder-row-${f.id}`}>
                  <IconChip name={f.icon} size={20} side={40} tint={accent} />
                  <Text style={styles.name} numberOfLines={1}>
                    {f.name}
                  </Text>
                  {rowActions(
                    f.id,
                    f.name,
                    folders.findIndex((x) => x.id === f.id),
                    folders.length,
                    move,
                    setRenameId,
                    'folder',
                  )}
                </View>
              ))}
            </View>
          </>
        )}
        {deviceWithVideos.length > 0 ? (
          <>
            <Text style={styles.sectionTitle}>{strings.deviceFoldersSection}</Text>
            <Text style={styles.note}>{strings.folderOrderNote}</Text>
            <View style={styles.card}>
              {deviceWithVideos.map((f, index) =>
                deviceRow(f, index, deviceWithVideos.length),
              )}
            </View>
          </>
        ) : null}
        {deviceEmpty.length > 0 ? (
          <>
            <Text style={styles.sectionTitle}>{strings.deviceFoldersEmptySection}</Text>
            <Text style={styles.note}>{strings.deviceFoldersEmptyNote}</Text>
            <View style={styles.card}>
              {deviceEmpty.map((f) => (
                <View key={f.id} style={styles.row} testID={`device-empty-row-${f.id}`}>
                  <IconChip name="folder" size={20} side={40} tint={accent} />
                  <Text style={styles.name} numberOfLines={1}>
                    {f.name}
                  </Text>
                  <Pressable
                    onPress={() => removeEmptyFolders([f])}
                    disabled={removing}
                    style={[styles.iconButton, removing && styles.menuDisabled]}
                    accessibilityRole="button"
                    accessibilityLabel={`${strings.folderDeleteEmptyAction}: ${f.name}`}
                    testID={`device-empty-delete-${f.id}`}
                  >
                    <Icon name="trash-outline" size={20} color={colors.danger} />
                  </Pressable>
                </View>
              ))}
            </View>
            <Pressable
              style={[styles.removeAll, removing && styles.menuDisabled]}
              disabled={removing}
              onPress={() => removeEmptyFolders(deviceEmpty)}
              accessibilityRole="button"
              accessibilityLabel={strings.folderDeleteEmptyAll(deviceEmpty.length)}
              testID="device-empty-delete-all"
            >
              <Text style={styles.removeAllText}>
                {strings.folderDeleteEmptyAll(deviceEmpty.length)}
              </Text>
            </Pressable>
            {lastRemoved != null ? (
              <Text style={styles.note} testID="folder-removed-log">
                {strings.folderDeleteEmptyLog(lastRemoved)}
              </Text>
            ) : null}
          </>
        ) : null}
      </ScrollView>


      <FolderMetaSheet
        visible={renameFolder != null}
        title={strings.renameFolder}
        initialName={renameFolder?.name ?? ''}
        initialIcon={renameFolder?.icon ?? 'folder'}
        submitLabel={strings.confirm}
        onSubmit={(name, icon) => {
          const target = renameFolder;
          if (!target) {
            return;
          }
          // An unchanged name (icon-only edit) is never a duplicate, even if two
          // folders already share a name.
          const unchanged = sanitizeUserFolderName(name) === sanitizeUserFolderName(target.name);
          if (!unchanged && isUserFolderNameTaken(name, folders, target.id)) {
            showToast(strings.folderNameTaken);
            return; // the sheet stays open so he can pick another name
          }
          setRenameId(null);
          void (async () => {
            const store = useUserFoldersStore.getState();
            const nameOk = await store.renameUserFolder(target.id, name);
            const iconOk = await store.setUserFolderIcon(target.id, icon);
            showToast(nameOk && iconOk ? strings.folderRenamedToast : strings.folderSaveFailed);
          })();
        }}
        onClose={() => setRenameId(null)}
      />

      {/* Name only: a device folder has no icon of its own. */}
      <FolderMetaSheet
        visible={deviceRenameFolder != null}
        title={strings.renameFolder}
        initialName={deviceBaseNames.get(deviceRenameId ?? '') ?? deviceRenameFolder?.name ?? ''}
        initialIcon="folder"
        submitLabel={strings.confirm}
        showIconPicker={false}
        onSubmit={(name) => {
          const target = deviceRenameFolder;
          if (!target) {
            return;
          }
          setDeviceRenameId(null);
          void useFolderOverridesStore
            .getState()
            .renameFolder(target.id, name)
            .then((ok) => showToast(ok ? strings.folderRenamedToast : strings.folderSaveFailed));
        }}
        onClose={() => setDeviceRenameId(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xl,
    includeFontPadding: false,
  },
  content: { padding: spacing.md, paddingBottom: spacing.xxl, gap: spacing.md },
  note: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: fontSizes.sm },
  sectionTitle: {
    color: colors.textSecondary,
    fontFamily: fonts.bold,
    fontSize: fontSizes.sm,
    marginTop: spacing.sm,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
    ...softShadow,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 60 },
  name: { flex: 1, color: colors.text, fontFamily: fonts.semiBold, fontSize: fontSizes.md },
  dots: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  menuTitle: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  menuItem: { minHeight: 52, justifyContent: 'center', paddingHorizontal: spacing.lg },
  menuDisabled: { opacity: 0.35 },
  menuText: { color: colors.text, fontFamily: fonts.regular, fontSize: fontSizes.md },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  iconButton: {
    width: hitTarget,
    height: hitTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.card,
  },
  removeAll: {
    marginTop: spacing.sm,
    alignItems: 'center',
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.danger,
    paddingVertical: spacing.sm,
  },
  removeAllText: { color: colors.danger, fontFamily: fonts.bold, fontSize: fontSizes.sm },
});
