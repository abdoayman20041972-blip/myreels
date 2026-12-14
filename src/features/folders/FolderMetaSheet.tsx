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
  actionsFirst = false,
}: {
  initialName?: string;
  initialIcon?: UserFolderIcon;
  submitLabel: string;
  onSubmit: (name: string, icon: UserFolderIcon) => void;
  onBack?: () => void;
  /** 8.2.0 — device folders have no icon of their own: name only. */
  showIconPicker?: boolean;
  /** 8.2.0 — put the confirm button ABOVE the field. He reported the button
   *  hidden behind the keyboard even with the inline sheet, and a bottom
   *  button depends on the lift math being right at his font scale; above the
   *  field it is never the thing the keyboard covers. */
  actionsFirst?: boolean;
}): React.JSX.Element {
  const [name, setName] = useState(initialName);
  const [icon, setIcon] = useState<UserFolderIcon>(initialIcon);
  const clean = sanitizeUserFolderName(name);
  const actions = (
    <View style={[styles.formActions, actionsFirst && styles.formActionsFirst]}>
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
      {actionsFirst ? actions : null}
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
      {showIconPicker ? (
        <>
          <Text style={styles.iconLabel}>{strings.createFolderIconLabel}</Text>
          <FolderIconGrid selected={icon} onSelect={setIcon} />
        </>
      ) : null}
      {actionsFirst ? null : actions}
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
  // 8.2.0 — `inline` is the actual fix for the confirm button hiding under
  // the keyboard: a Modal sheet is its own Dialog window and the keyboard
  // belongs to the MAIN window, so the lift math never saw it (that is what the
  // 8.1.0 note means by "Modal sheets are not measured"). The comments sheet
  // has worked all along because it passes inline.
  return (
    <Sheet visible={visible} onClose={onClose} keyboardLift inline>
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
        actionsFirst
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
  /** 8.2.0 — the actions row when it sits ABOVE the field (rename sheet). */
  formActionsFirst: {
    marginTop: 0,
    marginBottom: spacing.sm,
    justifyContent: 'flex-start',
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
