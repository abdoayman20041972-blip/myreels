import { appAlert } from '@/ui/appDialog';
import { isDecoySession } from '@/state/decoyStore';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { openDatabase } from '@/data/db';
import * as commentsRepo from '@/data/commentsRepo';
import type { CommentWithVideo } from '@/data/commentsRepo';
import { useLibraryStore } from '@/state/libraryStore';
import { useUiStore } from '@/state/uiStore';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { pluralizeCount } from '@/domain/arabicPlural';
import { formatDateTimeArabic } from '@/domain/timestamp';
import { formatNoteTime } from '@/domain/timedNotes';
import { setPendingSeek } from '@/services/seekBridge';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';

/**
 * v2.2 — "تعليقاتي": every comment the user wrote, newest first, with the
 * video it was written on (folder · filename · date). Tap a row to open that
 * video in its feed; long-press to delete the comment.
 *
 * Tap guards: a comment on a missing file cannot be played, and a hidden
 * video requires the hidden-folder session to be unlocked first.
 */
export default function CommentsHistoryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [comments, setComments] = useState<CommentWithVideo[]>([]);
  const folders = useLibraryStore((s) => s.folders);
  const showToast = useUiStore((s) => s.showToast);

  const load = useCallback(async () => {
    const db = await openDatabase();
    const all = await commentsRepo.listAllWithVideo(db);
    // Prompt 5: a decoy session only sees notes of videos it can see.
    const known = useLibraryStore.getState().videos;
    setComments(isDecoySession() ? all.filter((c) => known.has(c.video_id)) : all);
  }, []);

  // v5.6 — the focus effect alone covers the first mount too; the extra
  // plain useEffect used to double-read the DB on every open.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const openVideo = (comment: CommentWithVideo) => {
    if (comment.is_missing === 1) {
      showToast(strings.videoGoneToast);
      return;
    }
    if (comment.is_hidden === 1 && !useUiStore.getState().hiddenUnlocked) {
      showToast(strings.hiddenLockedToast);
      return;
    }
    if (comment.position_ms != null) {
      setPendingSeek(comment.video_id, comment.position_ms);
    }
    if (comment.is_hidden === 1) {
      router.push(`/feed/hidden?startVideoId=${comment.video_id}`);
      return;
    }
    router.push(`/feed/${comment.folder_id}?startVideoId=${comment.video_id}`);
  };

  const confirmDelete = (comment: CommentWithVideo) => {
    appAlert(strings.deleteCommentTitle, strings.deleteCommentBody, [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.delete,
        style: 'destructive',
        onPress: () => {
          void (async () => {
            const db = await openDatabase();
            await commentsRepo.deleteComment(db, comment.id);
            useLibraryStore.getState().bumpCommentCount(comment.video_id, -1);
            await load();
            showToast(strings.commentDeletedToast);
          })();
        },
      },
    ]);
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.md }]}>
      <View style={styles.headerRow}>
        <Pressable
          onPress={() => router.back()}
          style={styles.backButton}
          hitSlop={10}
          accessibilityLabel={strings.back}
        >
          {/* v6.6 — RTL back chevron points RIGHT (›). */}
          <Icon name="chevron-forward" size={28} color={colors.text} />
        </Pressable>
        <View style={styles.headerInfo}>
          <Text style={styles.title} numberOfLines={1}>
            {strings.commentsHistoryTitle}
          </Text>
          <Text style={styles.subtitle}>
            {pluralizeCount(comments.length, strings.commentsCountForms)}
          </Text>
        </View>
        <Icon name="chatbubbles-outline" size={22} color={colors.textSecondary} />
      </View>

      {comments.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Icon name="chatbubble-ellipses-outline" size={48} color={colors.textSecondary} />
          <Text style={styles.emptyText}>{strings.commentsHistoryEmpty}</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.listWrap}>
          {comments.map((comment) => {
            const folderName = folders.get(comment.folder_id)?.display_name ?? comment.folder_id;
            return (
              <Pressable
                key={comment.id}
                style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                onPress={() => openVideo(comment)}
                onLongPress={() => confirmDelete(comment)}
                delayLongPress={350}
                accessibilityLabel={`${strings.comment}: ${comment.body.slice(0, 40)}`}
              >
                {comment.position_ms != null ? (
                  <Text style={styles.timeChip}>{formatNoteTime(comment.position_ms)}</Text>
                ) : null}
                <Text style={styles.body}>{comment.body}</Text>
                <View style={styles.metaRow}>
                  <Icon name="folder-outline" size={13} color={colors.textSecondary} />
                  <Text style={styles.metaText} numberOfLines={1}>
                    {folderName}
                  </Text>
                  <Icon name="videocam-outline" size={13} color={colors.textSecondary} />
                  <Text style={styles.metaText} numberOfLines={1}>
                    {comment.video_filename}
                  </Text>
                </View>
                <Text style={styles.date}>{formatDateTimeArabic(comment.created_at)}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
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
    includeFontPadding: false,
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    includeFontPadding: false,
  },
  listWrap: {
    padding: spacing.sm,
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
  },
  row: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  rowPressed: {
    opacity: 0.7,
  },
  timeChip: {
    alignSelf: 'flex-start',
    direction: 'ltr',
    color: colors.text,
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    marginBottom: spacing.xs,
    overflow: 'hidden',
    fontFamily: fonts.bold,
    fontSize: fontSizes.xs,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  body: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    // v6.8.2 — pinned direction: comment bodies read right-to-left.
    // Android maps 'right' to ALIGN_OPPOSITE, which under a forced RTL
    // paragraph lands on the LEFT. 'auto' = start = right for RTL text.
    textAlign: 'auto',
    writingDirection: 'rtl',
    // Deep-audit P2-1 — relative 1.5× line box (the v6.8.2 convention):
    // scales with the selected family's metrics instead of clipping its
    // ascenders/descenders.
    lineHeight: fontSizes.md * 1.5,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    // v6.8.2 — one even rhythm between icon / folder / video (the old mix
    // of a 4dp gap and a 12dp trailing margin crowded some pairs and left
    // a hole after others).
    gap: 6,
    marginTop: spacing.sm,
  },
  metaText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    includeFontPadding: false,
    // v6.8.2 — long folder/video names ELLIPSIZE instead of squeezing
    // the pair off the row: shrink allowed, wrap never.
    flexShrink: 1,
    minWidth: 0,
  },
  date: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    marginTop: 2,
    // Android maps 'right' to ALIGN_OPPOSITE, which under a forced RTL
    // paragraph lands on the LEFT. 'auto' = start = right for RTL text.
    textAlign: 'auto',
    writingDirection: 'rtl',
    includeFontPadding: false,
  },
  emptyWrap: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xxl,
    gap: spacing.md,
  },
  emptyText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    textAlign: 'center',
  },
});
