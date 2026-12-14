import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Sheet, SheetHandle } from '@/ui/Sheet';
import { VideoGrid } from '@/features/folders/VideoGrid';
import { FolderMetaForm } from '@/features/folders/FolderMetaSheet';
import { Icon } from '@/ui/Icon';
import { useAccent } from '@/ui/useAccent';
import { useUiStore } from '@/state/uiStore';
import { useUserFoldersStore } from '@/state/userFoldersStore';
import { strings } from '@/ui/strings.ar';
import { brandViolet, colors, fonts, fontSizes, radius, spacing, withAlpha } from '@/ui/theme';
import { matchesQuery } from '@/domain/search';
import { isLibraryVisible } from '@/domain/visibility';
import { pluralizeCount } from '@/domain/arabicPlural';
import { useLibraryStore } from '@/state/libraryStore';
import { useDebouncedValue } from '@/ui/useDebouncedValue';
import { hapticSuccess } from '@/ui/haptics';
import type { VideoRow } from '@/data/types';

/**
 * v6.5 — the CREATE-FOLDER flow («مجلد جديد»), exactly as the user asked:
 *
 *  +  → step 1: EVERY app video in one grid + a SEARCH bar to find the ones
 *              to add (tap = checkmark; no destructive 20-cap here — a
 *              playlist may hold as many videos as the user wants).
 *     → step 2: name the folder + pick one of 16 offered icons.
 *     → create.
 *
 * Also supports the second entry the user described: long-press-select
 * videos anywhere → «مجلد جديد» from the selection bar → preselected, the
 * flow starts directly at step 2 (name + icon).
 */

/** G-01 (phase-5 audit) — the stable default for `preselectedIds`. A fresh
 *  inline `[]` per parent render would re-run the open-sync effect below and
 *  wipe the user's in-sheet toggles while the picker is open; a module-level
 *  constant keeps the effect deps stable when the prop is omitted. */
const EMPTY_IDS: string[] = [];

export function CreateFolderSheet({
  visible,
  preselectedIds = EMPTY_IDS,
  startAtNameStep = false,
  onClose,
}: {
  visible: boolean;
  /** Videos already chosen (selection-bar entry) — flow starts at the name step. */
  preselectedIds?: string[];
  /** Skip the picker (used with preselectedIds). */
  startAtNameStep?: boolean;
  onClose: () => void;
}): React.JSX.Element | null {
  const insets = useSafeAreaInsets();
  const accent = useAccent();
  const videos = useLibraryStore((s) => s.videos);
  const commentCounts = useLibraryStore((s) => s.commentCounts);
  const createUserFolder = useUserFoldersStore((s) => s.createUserFolder);
  const showToast = useUiStore((s) => s.showToast);

  const [step, setStep] = useState<'pick' | 'name'>(startAtNameStep ? 'name' : 'pick');
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(preselectedIds));
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);

  // Reset the flow once the sheet closes (async hop — the codebase's
  // set-state-in-effect pattern), so a cancelled create never leaks its
  // half-picked state into the next open.
  //
  // G-01 (phase-5 audit) — the sheet mounts ONCE with visible=false and
  // empty ids; `useState(() => new Set(preselectedIds))` captured that empty
  // set forever, so opening it later from the selection bar showed «0
  // فيديو» and created an EMPTY folder. The sync now runs on EVERY visible
  // flip: opening adopts the caller's preselected ids, closing clears them.
  // Callers must pass a STABLE preselectedIds reference while the sheet is
  // open (folder/[id] memoizes its selection ids; AddToFolderSheet memoizes
  // its seeded array; the EMPTY_IDS default covers everyone else) so an
  // unrelated parent re-render can never reset in-progress picks.
  useEffect(() => {
    const t = setTimeout(() => {
      setStep(startAtNameStep ? 'name' : 'pick');
      setSelected(visible ? new Set(preselectedIds) : new Set());
      setQuery('');
    }, 0);
    return () => clearTimeout(t);
  }, [visible, startAtNameStep, preselectedIds]);

  // Same debounced matcher the main search uses.
  const debouncedQuery = useDebouncedValue(query, 180);
  const candidates = useMemo(() => {
    const list: VideoRow[] = [];
    for (const v of videos.values()) {
      if (isLibraryVisible(v)) {
        list.push(v);
      }
    }
    list.sort((a, b) => b.file_created_at - a.file_created_at);
    return list;
  }, [videos]);
  const filtered = useMemo(() => {
    const q = (query.trim() === '' ? '' : debouncedQuery).trim();
    if (!q) {
      return candidates;
    }
    return candidates.filter(
      (v) => matchesQuery(v.custom_name ?? v.filename, q) || matchesQuery(v.filename, q),
    );
  }, [candidates, query, debouncedQuery]);

  const toggle = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const submit = useCallback(
    (name: string, icon: Parameters<typeof createUserFolder>[1]) => {
      if (busy) {
        return;
      }
      setBusy(true);
      void (async () => {
        const id = await createUserFolder(name, icon, [...selected]);
        setBusy(false);
        if (id) {
          hapticSuccess();
          showToast(
            strings.createFolderDoneToast
              .replace('%1', name)
              .replace('%2', String(selected.size)),
          );
          onClose();
          setStep(startAtNameStep ? 'name' : 'pick');
          setSelected(new Set());
          setQuery('');
        } else {
          showToast(strings.createFolderFailedToast);
        }
      })();
    },
    [busy, createUserFolder, selected, showToast, onClose, startAtNameStep],
  );

  if (!visible) {
    return null;
  }

  if (step === 'name') {
    return (
      /* 8.2.0 — the NAME step is INLINE, the same remedy the rename sheet
         (FolderMetaSheet) got: a Modal sheet's keyboard belongs to the main
         window, so the lift never saw it and whatever sat at the bottom of the
         panel was clipped. Inline needs a full-area parent, and every caller
         already mounts this sheet at its screen root (the folders tab, the
         folder screen, the feed's «إضافة إلى مجلد»), outside any scrolling
         content. measureGap={false} drops the panel-gap filler that pushed the
         rename sheet's last row past the edge on his phone; scroll is the
         safety net; the panel's numeric cap (Sheet, keyboardLift) sizes it to
         the room above the keyboard. The field and «إنشاء المجلد» stay together
         at the top of that body, the icon grid after them. ONLY this step
         changes: the picker below is still a Modal sheet with its fixed 80%. */
      <Sheet visible onClose={onClose} keyboardLift inline measureGap={false} scroll>
        <SheetHandle />
        <Text style={styles.title}>{strings.createFolderTitle}</Text>
        <Text style={styles.stepHint}>{strings.createFolderNameStep}</Text>
        <Text style={styles.countChipText}>
          {pluralizeCount(selected.size, strings.videosCountForms)}
        </Text>
        <FolderMetaForm
          submitLabel={strings.createFolderDone}
          onSubmit={submit}
          onBack={startAtNameStep ? undefined : () => setStep('pick')}
        />
      </Sheet>
    );
  }

  return (
    /* v6.5.2 — FIXED panel height: with the old content-sized sheet the
       `flex: 1` video grid had no height to resolve against on Android and
       collapsed to zero, so the user saw only the search bar + «التالي».
       A fixed 80% panel gives the grid a real flex box; the bottom action
       bar stays pinned and the sheet stays responsive to screen size. */
    <Sheet visible onClose={onClose} height="80%">
      <SheetHandle />
      <Text style={styles.title}>{strings.createFolderTitle}</Text>

      {/* The picker's search bar (mirrors the main search styling). */}
      <View style={styles.searchRow}>
        <View style={[styles.searchBar, query.length > 0 && { borderColor: withAlpha(accent, 0.55) }]}>
          <Icon name="search" size={18} color={colors.textSecondary} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder={strings.searchPlaceholder}
            placeholderTextColor={colors.textSecondary}
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel={strings.searchPlaceholder}
          />
          {query.length > 0 ? (
            <Pressable
              onPress={() => setQuery('')}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={strings.a11yClearSearch}
            >
              <Icon name="close" size={18} color={colors.textSecondary} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <VideoGrid
        style={styles.gridFlex}
        videos={filtered}
        commentCounts={commentCounts}
        onVideoPress={toggle}
        selection={{ active: true, isSelected: (id) => selected.has(id), onToggle: toggle }}
        contentContainerStyle={styles.gridContent}
        keyboardShouldPersistTaps="handled"
      />

      {/* The bottom action bar: live count + التالي. */}
      <View style={[styles.bottomBar, { paddingBottom: Math.max(spacing.md, insets.bottom) }]}>
        <Text style={styles.countText}>
          {selected.size > 0
            ? pluralizeCount(selected.size, strings.videosCountForms)
            : strings.createFolderNoVideos}
        </Text>
        <Pressable
          style={[styles.nextButton, selected.size === 0 && styles.nextDisabled]}
          disabled={selected.size === 0}
          onPress={() => setStep('name')}
          accessibilityRole="button"
          accessibilityLabel={strings.createFolderNext}
        >
          <Text style={styles.nextButtonText}>{strings.createFolderNext}</Text>
          {/* v6.6 — RTL: «التالي» advances LEFTWARD (the flow runs right→left),
              so the glyph is arrow-back (←); arrow-forward rendered → and read
              as "back to the picker". */}
          <Icon name="arrow-back" size={18} color={colors.onInk} />
        </Pressable>
      </View>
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
  },
  stepHint: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    textAlign: 'center',
    marginHorizontal: spacing.lg,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  countChipText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  searchRow: {
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    minHeight: 44,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    paddingVertical: 0,
    // v6.8.2 — explicit centering under every family's metrics.
    textAlignVertical: 'center',
    includeFontPadding: false,
    writingDirection: 'rtl',
  },
  gridFlex: {
    flex: 1,
  },
  gridContent: {
    padding: spacing.sm,
    paddingBottom: spacing.xxl,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.elevated,
  },
  countText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    includeFontPadding: false,
  },
  nextButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 46,
    borderRadius: radius.pill,
    // v6.7 — the primary CTA wears the brand violet, not the red accent.
    backgroundColor: brandViolet,
    paddingHorizontal: spacing.xl,
  },
  nextDisabled: {
    opacity: 0.45,
  },
  nextButtonText: {
    color: colors.onInk,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
    includeFontPadding: false,
  },
});
