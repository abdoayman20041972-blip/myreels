import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/ui/Icon';
import { IconChip } from '@/ui/IconChip';
import { Sheet, SheetHandle } from '@/ui/Sheet';
import { strings } from '@/ui/strings.ar';
import { useUiStore } from '@/state/uiStore';
import { useUserFoldersStore, useVisibleUserFolders } from '@/state/userFoldersStore';
import { FolderMetaSheet } from '@/features/folders/FolderMetaSheet';
import { isUserFolderNameTaken, sanitizeUserFolderName } from '@/domain/userFolders';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, fontSizes, radius, softShadow, spacing } from '@/ui/theme';

/**
 * 8.0.4 — «ترتيب المجلدات»: the user's own folders in their saved order. Each
 * row has a three-dots menu: rename (the existing rename sheet) and move
 * up / down. Touches user folders only: no videos, files or encryption.
 *
 * 8.2.0 — the DEVICE folders («مجلدات الجهاز») are NOT here any more: he
 * renames them from the ⋮ on their own card and reorders them by dragging the
 * card on the folders screen. Their names/order still live in the same
 * settings keys (data/folderOverrideRepo) and are still display-only.
 */
export default function FolderOrderScreen(): React.JSX.Element {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const accent = useAccent();
  const showToast = useUiStore((s) => s.showToast);
  const folders = useVisibleUserFolders();
  const [menuId, setMenuId] = useState<string | null>(null);
  const [renameId, setRenameId] = useState<string | null>(null);

  const menuIndex = folders.findIndex((f) => f.id === menuId);
  const menuFolder = menuIndex >= 0 ? folders[menuIndex] : null;
  const renameFolder = folders.find((f) => f.id === renameId) ?? null;

  const move = useCallback((id: string, direction: 'up' | 'down') => {
    setMenuId(null);
    void useUserFoldersStore
      .getState()
      .moveUserFolder(id, direction)
      .then((ok) => {
        if (!ok) {
          showToast(strings.folderSaveFailed);
        }
      });
  }, [showToast]);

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
                  <Pressable
                    onPress={() => setMenuId(f.id)}
                    style={styles.dots}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`${strings.folderMenuLabel}: ${f.name}`}
                    testID={`folder-menu-${f.id}`}
                  >
                    <Icon name="ellipsis-vertical" size={20} color={colors.textSecondary} />
                  </Pressable>
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>

      <Sheet visible={menuFolder != null} onClose={() => setMenuId(null)}>
        <SheetHandle />
        {menuFolder ? (
          <View>
            <Text style={styles.menuTitle} numberOfLines={1}>
              {menuFolder.name}
            </Text>
            <Pressable
              style={styles.menuItem}
              onPress={() => {
                setRenameId(menuFolder.id);
                setMenuId(null);
              }}
              accessibilityRole="button"
            >
              <Text style={styles.menuText}>{strings.folderMenuRename}</Text>
            </Pressable>
            <Pressable
              style={[styles.menuItem, menuIndex === 0 && styles.menuDisabled]}
              disabled={menuIndex === 0}
              onPress={() => move(menuFolder.id, 'up')}
              accessibilityRole="button"
              accessibilityState={{ disabled: menuIndex === 0 }}
            >
              <Text style={styles.menuText}>{strings.folderMoveUp}</Text>
            </Pressable>
            <Pressable
              style={[styles.menuItem, menuIndex === folders.length - 1 && styles.menuDisabled]}
              disabled={menuIndex === folders.length - 1}
              onPress={() => move(menuFolder.id, 'down')}
              accessibilityRole="button"
              accessibilityState={{ disabled: menuIndex === folders.length - 1 }}
            >
              <Text style={styles.menuText}>{strings.folderMoveDown}</Text>
            </Pressable>
          </View>
        ) : null}
      </Sheet>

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
});
