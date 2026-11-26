import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isBlankNote, removeNote, upsertNote, type FacadeNote } from '@/domain/facadeNotes';
import { noteSecretCandidate, type FacadeLockMethod } from '@/domain/facadeSecret';
import { loadFacadeNotes, saveFacadeNotes } from '@/services/facadeNotesStore';
import { Icon } from '@/ui/Icon';
import { absoluteFill } from '@/ui/theme';
import { strings } from '@/ui/strings.ar';

/**
 * Disguise: a plain notepad. Hidden: saving a new note whose BODY is empty
 * and whose title is the lock secret opens the real app (`onSecret` resolves
 * true then); a long press on the notes icon calls `onReveal`.
 */
type Props = {
  lockMethod: FacadeLockMethod;
  onTrySecret?: (text: string) => Promise<boolean>;
  onReveal?: () => void;
};

type Draft = { id: string; title: string; body: string; isNew: boolean };

export function NotesFacade({ lockMethod, onTrySecret, onReveal }: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const [notes, setNotes] = useState<FacadeNote[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);

  useEffect(() => {
    void loadFacadeNotes().then(setNotes);
  }, []);

  const commit = useCallback((next: FacadeNote[]) => {
    setNotes(next);
    saveFacadeNotes(next);
  }, []);

  const save = useCallback(async () => {
    if (!draft) {
      return;
    }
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
        }),
      );
    }
    setDraft(null);
  }, [draft, lockMethod, onTrySecret, commit, notes]);

  if (draft) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 8 }]}>
        <View style={styles.bar}>
          <Pressable onPress={() => void save()} accessibilityRole="button">
            <Text style={styles.action}>{strings.facadeNotesSave}</Text>
          </Pressable>
          {!draft.isNew ? (
            <Pressable
              onPress={() => {
                commit(removeNote(notes, draft.id));
                setDraft(null);
              }}
              accessibilityRole="button"
            >
              <Text style={[styles.action, { color: '#C0392B' }]}>{strings.facadeNotesDelete}</Text>
            </Pressable>
          ) : null}
        </View>
        <TextInput
          value={draft.title}
          onChangeText={(title) => setDraft({ ...draft, title })}
          placeholder={strings.facadeNotesTitleHint}
          placeholderTextColor="#9A9A9A"
          style={styles.titleInput}
          autoCorrect={false}
          autoCapitalize="none"
        />
        <TextInput
          value={draft.body}
          onChangeText={(body) => setDraft({ ...draft, body })}
          placeholder={strings.facadeNotesBodyHint}
          placeholderTextColor="#9A9A9A"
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
        <Pressable onLongPress={onReveal} delayLongPress={1500} accessibilityRole="image">
          <Icon name="document-text-outline" size={30} color="#B26A00" />
        </Pressable>
        <Text style={styles.heading}>{strings.facadeNotesTitle}</Text>
      </View>
      <FlatList
        data={notes}
        keyExtractor={(n) => n.id}
        contentContainerStyle={{ paddingBottom: insets.bottom + 96 }}
        ListEmptyComponent={<Text style={styles.empty}>{strings.facadeNotesEmpty}</Text>}
        renderItem={({ item }) => (
          <Pressable
            style={styles.card}
            onPress={() =>
              setDraft({ id: item.id, title: item.title, body: item.body, isNew: false })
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
          </Pressable>
        )}
      />
      <Pressable
        style={[styles.fab, { bottom: insets.bottom + 24 }]}
        onPress={() => setDraft({ id: `n${Date.now()}`, title: '', body: '', isNew: true })}
        accessibilityRole="button"
        accessibilityLabel={strings.facadeNotesNew}
      >
        <Text style={styles.fabText}>+</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { ...absoluteFill, backgroundColor: '#FFF8E1', paddingHorizontal: 16 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  heading: { fontSize: 28, fontWeight: '700', color: '#3E2F00', paddingVertical: 12 },
  empty: { color: '#8D7B3A', fontSize: 16, textAlign: 'center', marginTop: 48 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    elevation: 1,
  },
  cardTitle: { fontSize: 17, fontWeight: '600', color: '#222222' },
  cardBody: { fontSize: 14, color: '#666666', marginTop: 4 },
  fab: {
    position: 'absolute',
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#F9A825',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  fabText: { fontSize: 32, color: '#FFFFFF', marginTop: -2 },
  bar: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8 },
  action: { fontSize: 17, fontWeight: '600', color: '#B26A00' },
  titleInput: { fontSize: 22, fontWeight: '600', color: '#222222', paddingVertical: 8 },
  bodyInput: { flex: 1, fontSize: 17, color: '#222222' },
});
