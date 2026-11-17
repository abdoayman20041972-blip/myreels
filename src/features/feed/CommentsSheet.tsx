import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Sheet, SheetHandle } from '@/ui/Sheet';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { formatDateTimeArabic } from '@/domain/timestamp';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';
import { useAccent } from '@/ui/useAccent';
import { useKeyboardLift } from '@/ui/useKeyboardLift';
import { openDatabase } from '@/data/db';
import * as commentsRepo from '@/data/commentsRepo';
import { useLibraryStore } from '@/state/libraryStore';
import type { CommentRow } from '@/data/types';

const MAX_COMMENT_LENGTH = 2000;

/**
 * Comments sheet (plan 5.7): list oldest-first with Arabic dates, add / edit /
 * delete (confirm), 2000-char limit, input stays visible with the keyboard.
 *
 * v2.1: KeyboardAvoidingView (unreliable for a Modal under Android
 * edge-to-edge) was replaced by the self-correcting useKeyboardLift — it
 * measures the real overlap, so it never double-lifts when the window
 * already resized.
 */
type CommentsSheetProps = {
  visible: boolean;
  videoId: string | null;
  onClose: () => void;
};

export function CommentsSheet({
  visible,
  videoId,
  onClose,
}: CommentsSheetProps): React.JSX.Element {
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  // v5.6 — one submit at a time: a fast double-tap on the send button used
  // to add the same comment twice (the button was only disabled on emptiness).
  const [submitting, setSubmitting] = useState(false);
  // v5.6 — auto-scroll to the newest comment after a reload (the list is
  // oldest-first, so a fresh comment landed BELOW the fold invisibly).
  const listRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const bumpCommentCount = useLibraryStore((s) => s.bumpCommentCount);
  const accent = useAccent();
  const wrapRef = useRef<ComponentRef<typeof View>>(null);
  const lift = useKeyboardLift(wrapRef, visible, 20);

  const load = useCallback(async () => {
    if (!videoId) {
      return;
    }
    const db = await openDatabase();
    const rows = await commentsRepo.listForVideo(db, videoId);
    setComments(rows);
    requestAnimationFrame(() => {
      listRef.current?.scrollToEnd({ animated: false });
    });
  }, [videoId]);

  useEffect(() => {
    if (visible) {
      setEditingId(null);
      setDraft('');
      void load();
    }
  }, [visible, load]);

  const submit = async () => {
    if (!videoId || submitting) {
      return;
    }
    const body = draft.trim();
    if (!body) {
      return;
    }
    if (body.length > MAX_COMMENT_LENGTH) {
      Alert.alert(strings.commentTooLong);
      return;
    }
    setSubmitting(true);
    try {
      const db = await openDatabase();
      if (editingId != null) {
        await commentsRepo.updateComment(db, editingId, body);
      } else {
        await commentsRepo.addComment(db, videoId, body);
        bumpCommentCount(videoId, 1);
      }
      setDraft('');
      setEditingId(null);
      await load();
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (comment: CommentRow) => {
    setEditingId(comment.id);
    setDraft(comment.body);
  };

  const confirmDelete = (comment: CommentRow) => {
    Alert.alert(strings.deleteCommentTitle, strings.deleteCommentBody, [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.delete,
        style: 'destructive',
        onPress: () => {
          void (async () => {
            if (!videoId) {
              return;
            }
            const db = await openDatabase();
            await commentsRepo.deleteComment(db, comment.id);
            bumpCommentCount(videoId, -1);
            if (editingId === comment.id) {
              setEditingId(null);
              setDraft('');
            }
            await load();
          })();
        },
      },
    ]);
  };

  const longPress = (comment: CommentRow) => {
    Alert.alert(strings.comment, comment.body.slice(0, 80), [
      { text: strings.cancel, style: 'cancel' },
      { text: strings.edit, onPress: () => startEdit(comment) },
      { text: strings.delete, style: 'destructive', onPress: () => confirmDelete(comment) },
    ]);
  };

  return (
    <Sheet visible={visible} onClose={onClose}>
      <View ref={wrapRef} style={[styles.flex, { paddingBottom: lift }]}>
        <SheetHandle />
        <Text style={styles.title}>{strings.comments}</Text>
        <ScrollView
          ref={listRef}
          style={[styles.list, lift > 0 && styles.listCompact]}
          keyboardShouldPersistTaps="handled"
        >
          {comments.length === 0 ? (
            <Text style={styles.empty}>{strings.commentHint}</Text>
          ) : (
            comments.map((comment) => (
              <Pressable
                key={comment.id}
                style={styles.commentRow}
                onLongPress={() => longPress(comment)}
                delayLongPress={350}
                accessibilityLabel={`${strings.comment}: ${comment.body.slice(0, 40)}`}
              >
                <Text style={styles.commentBody}>{comment.body}</Text>
                <Text style={styles.commentDate}>
                  {formatDateTimeArabic(comment.created_at)}
                </Text>
              </Pressable>
            ))
          )}
        </ScrollView>
        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            value={draft}
            onChangeText={setDraft}
            placeholder={editingId != null ? strings.editComment : strings.commentHint}
            placeholderTextColor={colors.textSecondary}
            multiline
            maxLength={MAX_COMMENT_LENGTH}
            textAlignVertical="top"
          />
          <Pressable
            style={[
              styles.sendButton,
              (!draft.trim() || draft.trim().length > MAX_COMMENT_LENGTH || submitting) &&
                styles.sendDisabled,
              { backgroundColor: draft.trim() && !submitting ? accent : colors.disabled },
            ]}
            onPress={() => void submit()}
            disabled={!draft.trim() || submitting}
            accessibilityRole="button"
            accessibilityLabel={strings.send}
          >
            <Icon name={editingId != null ? 'checkmark' : 'send'} size={22} />
          </Pressable>
        </View>
        {editingId != null ? (
          <Pressable
            onPress={() => {
              setEditingId(null);
              setDraft('');
            }}
            style={styles.cancelEdit}
          >
            <Text style={styles.cancelEditText}>{strings.cancel}</Text>
          </Pressable>
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: {
    minHeight: 320,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.lg,
    textAlign: 'center',
    marginTop: spacing.xs,
    marginBottom: spacing.sm,
  },
  list: {
    maxHeight: 380,
    paddingHorizontal: spacing.lg,
    flexGrow: 0,
  },
  listCompact: {
    // While the keyboard is up, keep the title + list visible above the input.
    maxHeight: 180,
  },
  empty: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    textAlign: 'center',
    paddingVertical: spacing.xl,
  },
  commentRow: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  commentBody: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
  },
  commentDate: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    marginTop: spacing.xs,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    gap: spacing.sm,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  sendButton: {
    width: hitTarget,
    height: hitTarget,
    borderRadius: radius.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendDisabled: {
    backgroundColor: colors.disabled,
  },
  cancelEdit: {
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  cancelEditText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
});
