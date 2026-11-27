import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  filterNotes,
  isBlankNote,
  noteDateLabel,
  removeNote,
  restoreNote,
  upsertNote,
  type FacadeNote,
} from '@/domain/facadeNotes';
import { facadeArmUntil, isFacadeArmText, isFacadeArmed } from '@/domain/facadeArm';
import { noteSecretCandidate, type FacadeLockMethod } from '@/domain/facadeSecret';
import { loadFacadeNotes, saveFacadeNotes } from '@/services/facadeNotesStore';
import { absoluteFill } from '@/ui/theme';
import { strings } from '@/ui/strings.ar';

/**
 * Disguise: a plain notepad. Hidden: saving a new note whose BODY is empty
 * and whose title is the lock secret opens the real app (`onTrySecret`
 * resolves true then); a long press on the notes icon calls `onReveal`.
 * The look is fixed (own colours, own icons): it never follows the app theme.
 */
type Props = {
  lockMethod: FacadeLockMethod;
  onTrySecret?: (text: string) => Promise<boolean>;
  onReveal?: () => void;
};

type Draft = { id: string; title: string; body: string; isNew: boolean; pinned: boolean };

const UNDO_MS = 5000;

export function NotesFacade({ lockMethod, onTrySecret, onReveal }: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const [notes, setNotes] = useState<FacadeNote[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [query, setQuery] = useState('');
  const [now] = useState(() => Date.now());
  const [undo, setUndo] = useState<FacadeNote | null>(null);
  // Lock-screen entry: step 1 (123 saved in a note) arms it, step 2 is the
  // long press on the notes icon. A ref: nothing visible changes.
  const armedUntilRef = useRef(0);
  const revealIfArmed = useCallback(() => {
    if (isFacadeArmed(armedUntilRef.current, Date.now())) {
      armedUntilRef.current = 0;
      onReveal?.();
    }
  }, [onReveal]);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    void loadFacadeNotes().then(setNotes);
    return () => {
      if (undoTimer.current) {
        clearTimeout(undoTimer.current);
      }
    };
  }, []);

  const commit = useCallback((next: FacadeNote[]) => {
    setNotes(next);
    saveFacadeNotes(next);
  }, []);

  const save = useCallback(async () => {
    if (!draft) {
      return;
    }
    // Step 1 of the lock-screen entry: a NEW note holding only the arm text
    // (title or body). Arms locally and is discarded: no note is kept.
    if (
      draft.isNew &&
      ((isFacadeArmText(draft.title) && draft.body.trim() === '') ||
        (isFacadeArmText(draft.body) && draft.title.trim() === ''))
    ) {
      armedUntilRef.current = facadeArmUntil(Date.now());
      setDraft(null);
      return;
    }
    armedUntilRef.current = 0;
    const candidate = draft.isNew ? noteSecretCandidate(lockMethod, draft.title, draft.body) : null;
    if (candidate != null && onTrySecret) {
      const opened = await onTrySecret(candidate);
      if (opened) {
        return;
      }
      // Wrong guess: never keep a mistyped secret as a note.
      setDraft(null);
      return;
    }
    if (!isBlankNote(draft.title, draft.body)) {
      commit(
        upsertNote(notes, {
          id: draft.id,
          title: draft.title.trim(),
          body: draft.body,
          updatedAt: Date.now(),
          ...(draft.pinned ? { pinned: true } : {}),
        }),
      );
    }
    setDraft(null);
  }, [draft, lockMethod, onTrySecret, commit, notes]);

  const remove = useCallback(
    (id: string) => {
      const gone = notes.find((n) => n.id === id);
      commit(removeNote(notes, id));
      setDraft(null);
      if (gone) {
        setUndo(gone);
        if (undoTimer.current) {
          clearTimeout(undoTimer.current);
        }
        undoTimer.current = setTimeout(() => setUndo(null), UNDO_MS);
      }
    },
    [notes, commit],
  );

  const sections = useMemo(() => {
    const shown = filterNotes(notes, query);
    const pinned = shown.filter((n) => n.pinned === true);
    const rest = shown.filter((n) => n.pinned !== true);
    return [
      ...(pinned.length > 0 ? [{ key: 'p', title: strings.facadeNotesPinned, data: pinned }] : []),
      ...(rest.length > 0
        ? [{ key: 'o', title: pinned.length > 0 ? strings.facadeNotesOthers : '', data: rest }]
        : []),
    ];
  }, [notes, query]);

  if (draft) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 8, paddingBottom: insets.bottom }]}>
        <View style={styles.bar}>
          <Pressable onPress={() => void save()} accessibilityRole="button" hitSlop={10}>
            <Text style={styles.action}>{strings.facadeNotesSave}</Text>
          </Pressable>
          <View style={styles.barTools}>
            <Pressable
              onPress={() => setDraft({ ...draft, pinned: !draft.pinned })}
              accessibilityRole="button"
              accessibilityLabel={strings.facadeNotesPin}
              hitSlop={10}
            >
              <Ionicons
                name={draft.pinned ? 'pin' : 'pin-outline'}
                size={22}
                color={draft.pinned ? '#E0A100' : '#8A7A3F'}
              />
            </Pressable>
            {!draft.isNew ? (
              <Pressable
                onPress={() => remove(draft.id)}
                accessibilityRole="button"
                accessibilityLabel={strings.facadeNotesDelete}
                hitSlop={10}
              >
                <Ionicons name="trash-outline" size={22} color="#C0392B" />
              </Pressable>
            ) : null}
          </View>
        </View>
        <TextInput
          value={draft.title}
          onChangeText={(title) => setDraft({ ...draft, title })}
          placeholder={strings.facadeNotesTitleHint}
          placeholderTextColor="#B5A877"
          style={styles.titleInput}
          autoCorrect={false}
          autoCapitalize="none"
        />
        <View style={styles.rule} />
        <TextInput
          value={draft.body}
          onChangeText={(body) => setDraft({ ...draft, body })}
          placeholder={strings.facadeNotesBodyHint}
          placeholderTextColor="#B5A877"
          style={styles.bodyInput}
          multiline
          textAlignVertical="top"
        />
      </View>
    );
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top + 8 }]}>
      <View style={styles.headRow}>
        <Pressable onLongPress={revealIfArmed} delayLongPress={1500} accessibilityRole="image">
          <Ionicons name="document-text" size={30} color="#E0A100" />
        </Pressable>
        <Text style={styles.heading}>{strings.facadeNotesTitle}</Text>
      </View>
      <View style={styles.search}>
        <Ionicons name="search" size={18} color="#9A8B4F" />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={strings.facadeNotesSearch}
          placeholderTextColor="#9A8B4F"
          style={styles.searchInput}
          autoCorrect={false}
          autoCapitalize="none"
        />
      </View>
      <SectionList
        sections={sections}
        keyExtractor={(n) => n.id}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom + 110 }}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="document-text-outline" size={56} color="#D8C98A" />
            <Text style={styles.empty}>
              {query.trim() !== '' ? strings.facadeNotesNoResults : strings.facadeNotesEmpty}
            </Text>
          </View>
        }
        renderSectionHeader={({ section }) =>
          section.title !== '' ? <Text style={styles.sectionTitle}>{section.title}</Text> : null
        }
        renderItem={({ item }) => (
          <Pressable
            style={({ pressed }) => [styles.card, pressed && { opacity: 0.8 }]}
            onPress={() =>
              setDraft({
                id: item.id,
                title: item.title,
                body: item.body,
                isNew: false,
                pinned: item.pinned === true,
              })
            }
          >
            <Text style={styles.cardTitle} numberOfLines={1}>
              {item.title || item.body.split('\n')[0]}
            </Text>
            {item.title ? (
              <Text style={styles.cardBody} numberOfLines={2}>
                {item.body}
              </Text>
            ) : null}
            <Text style={styles.cardDate}>{noteDateLabel(item.updatedAt, now)}</Text>
          </Pressable>
        )}
      />
      {undo ? (
        <View style={[styles.snack, { bottom: insets.bottom + 92 }]}>
          <Text style={styles.snackText}>{strings.facadeNotesDeleted}</Text>
          <Pressable
            onPress={() => {
              commit(restoreNote(notes, undo));
              setUndo(null);
            }}
            hitSlop={10}
          >
            <Text style={styles.snackAction}>{strings.facadeNotesUndo}</Text>
          </Pressable>
        </View>
      ) : null}
      <Pressable
        style={[styles.fab, { bottom: insets.bottom + 24 }]}
        onPress={() =>
          setDraft({ id: `n${Date.now()}`, title: '', body: '', isNew: true, pinned: false })
        }
        accessibilityRole="button"
        accessibilityLabel={strings.facadeNotesNew}
      >
        <Ionicons name="add" size={32} color="#FFFFFF" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { ...absoluteFill, backgroundColor: '#FFF8E1', paddingHorizontal: 16 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  heading: { fontSize: 30, fontWeight: '700', color: '#3E2F00', paddingVertical: 10 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F4EAC4',
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  searchInput: { flex: 1, fontSize: 16, color: '#3E2F00', paddingVertical: 9 },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#8A7A3F',
    marginTop: 6,
    marginBottom: 8,
    marginHorizontal: 4,
  },
  emptyBox: { alignItems: 'center', marginTop: 64, gap: 12 },
  empty: { color: '#8D7B3A', fontSize: 16, textAlign: 'center' },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    elevation: 1,
  },
  cardTitle: { fontSize: 17, fontWeight: '600', color: '#222222' },
  cardBody: { fontSize: 14, color: '#666666', marginTop: 4, lineHeight: 20 },
  cardDate: { fontSize: 12, color: '#A89B66', marginTop: 8 },
  snack: {
    position: 'absolute',
    left: 16,
    right: 16,
    backgroundColor: '#3A3320',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    elevation: 6,
  },
  snackText: { color: '#FFF8E1', fontSize: 14 },
  snackAction: { color: '#FFC83D', fontSize: 14, fontWeight: '700' },
  fab: {
    position: 'absolute',
    right: 20,
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#F2A900',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 5,
  },
  bar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
  },
  barTools: { flexDirection: 'row', alignItems: 'center', gap: 20 },
  action: { fontSize: 17, fontWeight: '600', color: '#B26A00' },
  titleInput: { fontSize: 24, fontWeight: '700', color: '#222222', paddingVertical: 8 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: '#E5D79B', marginBottom: 8 },
  bodyInput: { flex: 1, fontSize: 17, lineHeight: 26, color: '#222222' },
});
