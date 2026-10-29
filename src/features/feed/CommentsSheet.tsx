import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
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
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';
import { openDatabase } from '@/data/db';
import * as commentsRepo from '@/data/commentsRepo';
import { useLibraryStore } from '@/state/libraryStore';
import type { CommentRow } from '@/data/types';

const MAX_COMMENT_LENGTH = 2000;

/**
 * Comments sheet (plan 5.7): list oldest-first with Arabic dates, add / edit /
 * delete (confirm), 2000-char limit, input stays visible with the keyboard.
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

  const bumpCommentCount = useLibraryStore((s) => s.bumpCommentCount);

  const load = useCallback(async () => {
    if (!videoId) {
      return;
    }
    const db = await openDatabase();
    const rows = await commentsRepo.listForVideo(db, videoId);
    setComments(rows);
  }, [videoId]);

  useEffect(() => {
    if (visible) {
      setEditingId(null);
      setDraft('');
      void load();
    }
  }, [visible, load]);

  const submit = async () => {
    if (!videoId) {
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
      <KeyboardAvoidingView
        behavior={Platform.OS === 'android' ? 'height' : 'padding'}
        style={styles.flex}
      >
        <SheetHandle />
        <Text style={styles.title}>{strings.comments}</Text>
        <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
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
                  {new Date(comment.created_at).toLocaleString('ar')}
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
            style={[styles.sendButton, (!draft.trim() || draft.trim().length > MAX_COMMENT_LENGTH) && styles.sendDisabled]}
            onPress={() => void submit()}
            disabled={!draft.trim()}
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
      </KeyboardAvoidingView>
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
    backgroundColor: colors.accent,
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
