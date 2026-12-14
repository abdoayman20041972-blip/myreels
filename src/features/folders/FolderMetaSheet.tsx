import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Sheet, SheetHandle } from '@/ui/Sheet';
import type { IconName } from '@/ui/Icon';
import { IconChip } from '@/ui/IconChip';
import { useAccent } from '@/ui/useAccent';
import { strings } from '@/ui/strings.ar';
import {
  USER_FOLDER_ICONS,
  USER_FOLDER_NAME_MAX,
  sanitizeUserFolderName,
  type UserFolderIcon,
} from '@/domain/userFolders';
import { brandViolet, colors, fonts, fontSizes, radius, spacing } from '@/ui/theme';

/**
 * v6.5 — the folder NAME + ICON form («سمِّ المجلد واختر أيقونته»).
 *
 * Used twice: the create flow's second step (CreateFolderSheet) and the
 * edit flow on a user-folder screen (rename / change icon). The icon grid
 * is a local building block of this sheet (single consumer).
 */

function FolderIconGrid({
  selected,
  onSelect,
}: {
  selected: UserFolderIcon;
  onSelect: (icon: UserFolderIcon) => void;
}): React.JSX.Element {
  const accent = useAccent();
  return (
    <View style={styles.iconGrid}>
      {USER_FOLDER_ICONS.map((icon) => {
        const isSelected = icon === selected;
        return (
          <Pressable
            key={icon}
            onPress={() => onSelect(icon)}
            accessibilityRole="button"
            accessibilityLabel={icon}
            accessibilityState={{ selected: isSelected }}
          >
            {/* v6.8.2 — the shared IconChip renders the cell (was a
                hand-drawn 48dp square), so «شكل خلفيات الأيقونات» reaches
                the picker too; the glyph is capped at ~60% of the side. */}
            <IconChip
              name={icon as IconName}
              size={22}
              side={48}
              tint={accent}
              iconColor={isSelected ? colors.text : colors.textSecondary}
              style={
                isSelected
                  ? [styles.iconCellSelected, { backgroundColor: accent, borderColor: accent }]
                  : styles.iconCellRest
              }
            />
          </Pressable>
        );
      })}
    </View>
  );
}

export function FolderMetaForm({
  initialName = '',
  initialIcon = 'folder',
  submitLabel,
  onSubmit,
  onBack,
  showIconPicker = true,
}: {
  initialName?: string;
  initialIcon?: UserFolderIcon;
  submitLabel: string;
  onSubmit: (name: string, icon: UserFolderIcon) => void;
  onBack?: () => void;
  /** 8.2.0 — device folders have no icon of their own: name only. */
  showIconPicker?: boolean;
}): React.JSX.Element {
  const [name, setName] = useState(initialName);
  const [icon, setIcon] = useState<UserFolderIcon>(initialIcon);
  const clean = sanitizeUserFolderName(name);
  const actions = (
    <View style={styles.formActions}>
      {onBack ? (
        <Pressable style={styles.ghostButton} onPress={onBack} accessibilityRole="button">
          <Text style={styles.ghostButtonText}>{strings.createFolderBack}</Text>
        </Pressable>
      ) : null}
      <Pressable
        style={[styles.submitButton, !clean && styles.submitDisabled]}
        onPress={() => (clean ? onSubmit(clean, icon) : undefined)}
        disabled={!clean}
        accessibilityRole="button"
        accessibilityLabel={submitLabel}
      >
        <Text style={styles.submitButtonText}>{submitLabel}</Text>
      </Pressable>
    </View>
  );
  return (
    <View>
      <TextInput
        style={styles.nameInput}
        value={name}
        onChangeText={setName}
        placeholder={strings.createFolderNamePlaceholder}
        placeholderTextColor={colors.textSecondary}
        maxLength={USER_FOLDER_NAME_MAX}
        returnKeyType="done"
        accessibilityLabel={strings.createFolderNamePlaceholder}
      />
      {/* 8.2.0 — the field and «تأكيد» stay TOGETHER, directly under each
          other; the icon grid comes after them. The sheet scrolls, so a tall
          grid scrolls instead of pushing the button off-screen — scrolling the
          whole body would make the button reachable but not visible with the
          field, which is what he asked for. */}
      {actions}
      {showIconPicker ? (
        <>
          <Text style={styles.iconLabel}>{strings.createFolderIconLabel}</Text>
          <FolderIconGrid selected={icon} onSelect={setIcon} />
        </>
      ) : null}
    </View>
  );
}

/** The sheet wrapper for the edit flow (rename / change icon). */
export function FolderMetaSheet({
  visible,
  title,
  initialName,
  initialIcon,
  submitLabel,
  onSubmit,
  onClose,
  showIconPicker = true,
}: {
  visible: boolean;
  title: string;
  initialName: string;
  initialIcon: UserFolderIcon;
  submitLabel: string;
  onSubmit: (name: string, icon: UserFolderIcon) => void;
  onClose: () => void;
  /** 8.2.0 — hide the icon grid for the device-folder rename. */
  showIconPicker?: boolean;
}): React.JSX.Element | null {
  // 8.2.0 — the sheet was reported twice for the same thing on the same
  // phone: the confirm button (then, after moving it, the name field) was cut
  // off at the sheet's bottom edge. That is EXACTLY the 8.1.0 password-sheet
  // symptom on this device, and the app's established remedy for it is
  // `measureGap={false}`: the panel-gap measurement added a filler under the
  // panel, which pushed the last row past the screen edge. With the filler
  // gone, the panel sizes to its content and `keyboardLift` (KeyboardStickyView)
  // rides it above the keyboard, so the field and the button below it are both
  // on screen. `scroll` is the safety net: if the content still cannot fit
  // (his font scale plus the icon grid), the sheet scrolls instead of clipping.
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      keyboardLift
      inline
      measureGap={false}
      scroll
    >
      <SheetHandle />
      <Text style={styles.title}>{title}</Text>
      {/* key: each OPEN re-seeds the form from the CURRENT props (a fresh
          mount beats a setState-in-effect, which the lint rightly flags). */}
      <FolderMetaForm
        key={visible ? `meta-${initialName}-${initialIcon}` : 'meta-closed'}
        initialName={initialName}
        initialIcon={initialIcon}
        submitLabel={submitLabel}
        onSubmit={onSubmit}
        showIconPicker={showIconPicker}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.lg,
    textAlign: 'center',
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  nameInput: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    minHeight: 48,
    marginHorizontal: spacing.lg,
    // v6.8.2 — single-line field: centered vertically under every family.
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
  iconLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  iconGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  /** v6.8.2 — the picker cell's two faces ride the shared IconChip: rest
   *  keeps the old raised-tile look; selected is a solid accent fill (the
   *  color itself is inline — it follows the live accent). */
  iconCellRest: {
    backgroundColor: colors.raised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  iconCellSelected: {
    borderWidth: 2,
  },
  formActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  submitButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.pill,
    // v6.7 — the create/rename submit wears the brand violet like every
    // primary CTA in the folder flows.
    backgroundColor: brandViolet,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitDisabled: {
    opacity: 0.45,
  },
  submitButtonText: {
    color: colors.onInk,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
  },
  ghostButton: {
    minHeight: 48,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostButtonText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
    includeFontPadding: false,
  },
});
