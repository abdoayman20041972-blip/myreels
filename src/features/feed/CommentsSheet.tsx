import { appAlert } from '@/ui/appDialog';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  AppState,
  Dimensions,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Sheet, SheetHandle } from '@/ui/Sheet';
import { IconChip } from '@/ui/IconChip';
import { strings } from '@/ui/strings.ar';
import { formatDateTimeArabic } from '@/domain/timestamp';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';
import { useAccent } from '@/ui/useAccent';
import { openDatabase } from '@/data/db';
import * as commentsRepo from '@/data/commentsRepo';
import { useLibraryStore } from '@/state/libraryStore';
import type { CommentRow } from '@/data/types';
import { formatNoteTime } from '@/domain/timedNotes';

const MAX_COMMENT_LENGTH = 2000;
/** v7.0.11 — a blur within this window of the focus, with no user action, is
 *  not the user closing the keyboard: it is the field being knocked out. */
const KNOCKOUT_MS = 900;
/** v7.0.11 — the line of timestamped events shown inside the sheet for
 *  keyboard debugging (focus / keyboard show / blur / hide / app state /
 *  window size). Off in release builds; flip to true only while chasing a
 *  keyboard bug on a real phone. */
const KEYBOARD_DEBUG = false;
/** v6.8.2 — the counter appears only NEAR the cap, not for every keystroke. */
const COUNTER_THRESHOLD = MAX_COMMENT_LENGTH - 200;

/**
 * Comments sheet (plan 5.7): list oldest-first with Arabic dates, add / edit /
 * delete (confirm), 2000-char limit, input stays visible with the keyboard.
 *
 * v7.0.6 — the panel rides just above the keyboard via Sheet's keyboardLift
 * (an exact translate by the keyboard extent; see useKeyboardHeight). The
 * old measured-overlap lift (useKeyboardLift, v6.8.2) always came out as 0
 * inside the sheet's Dialog — RN 0.88 derives screenY from the activity's
 * visible frame, which does not shrink for a keyboard owned by the dialog.
 *
 * v6.8.2 — the input-area repair pack:
 *  - the field and the send button share ONE 48dp height (44 vs 48 before);
 *  - the field's padding is symmetric (it had top-only padding, so the text
 *    hugged the bottom border);
 *  - the whole PANEL translates up by the keyboard overlap (Sheet offset)
 *    instead of growing inner padding — the old growth pushed the input row
 *    past the modal's maxHeight on short screens and it disappeared;
 *  - the send glyph flips horizontally under RTL (paper plane points INTO
 *    the reading direction) and rides the shared <IconChip>;
 *  - a character counter fades in at 1800/2000;
 *  - field / body / date pin textAlign + writingDirection to rtl.
 */
type CommentsSheetProps = {
  visible: boolean;
  videoId: string | null;
  onClose: () => void;
  /** Current playback position (ms) of the video; null/undefined = unknown. */
  getPositionMs?: () => number | null;
  /** Jump the video to a note's moment (ms). */
  onSeek?: (ms: number) => void;
};

export function CommentsSheet({
  visible,
  videoId,
  onClose,
  getPositionMs,
  onSeek,
}: CommentsSheetProps): React.JSX.Element {
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  // v5.6 — one submit at a time: a fast double-tap on the send button used
  // to add the same comment twice (the button was only disabled on emptiness).
  const [submitting, setSubmitting] = useState(false);
  // Prompt 4 — a new note is tied to the video's current second by default;
  // the chip lets the user make it a general note instead.
  const [timed, setTimed] = useState(true);
  const [nowMs, setNowMs] = useState<number | null>(null);
  // v5.6 — auto-scroll to the newest comment after a reload (the list is
  // oldest-first, so a fresh comment landed BELOW the fold invisibly).
  const listRef = useRef<ComponentRef<typeof ScrollView>>(null);
  // v7.0.0 — the field is focused explicitly on press so the keyboard rises
  // even when the touch is swallowed by the dialog window's focus handling.
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const bumpCommentCount = useLibraryStore((s) => s.bumpCommentCount);
  const accent = useAccent();
  const wrapRef = useRef<ComponentRef<typeof View>>(null);
  // v7.0.6 — still tracks focus for the compact list only (the list shrinks
  // while typing so the panel fits above the keyboard); the panel's lift
  // itself is driven by the keyboard events inside Sheet (keyboardLift).
  const focusAtRef = useRef(0);
  const refocusedRef = useRef(false);
  const visibleRef = useRef(visible);
  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);
  const t0Ref = useRef(0);
  const [debugLog, setDebugLog] = useState<string[]>([]);
  const note = useCallback((text: string) => {
    if (!KEYBOARD_DEBUG) {
      return;
    }
    const ms = Date.now() - t0Ref.current;
    setDebugLog((prev) => [...prev.slice(-7), `${ms}ms ${text}`]);
  }, []);
  useEffect(() => {
    if (!visible) {
      return;
    }
    t0Ref.current = Date.now();
    const show = Keyboard.addListener('keyboardDidShow', (e) =>
      note(
        `KB show h=${Math.round(e.endCoordinates.height)} y=${Math.round(e.endCoordinates.screenY)}`,
      ),
    );
    const hide = Keyboard.addListener('keyboardDidHide', () => note('KB hide'));
    const app = AppState.addEventListener('change', (st) => note(`app ${st}`));
    const dim = Dimensions.addEventListener(
      'change',
      ({ window }: { window: { width: number; height: number } }) =>
        note(`win ${Math.round(window.width)}x${Math.round(window.height)}`),
    );
    note(`open win ${Math.round(Dimensions.get('window').height)}`);
    return () => {
      show.remove();
      hide.remove();
      app.remove();
      dim.remove();
    };
  }, [visible, note]);
  const canSend =
    draft.trim().length > 0 && draft.trim().length <= MAX_COMMENT_LENGTH && !submitting;
  const showCounter = draft.length >= COUNTER_THRESHOLD;

  const latestVideoRef = useRef(videoId);
  useEffect(() => {
    latestVideoRef.current = videoId;
  }, [videoId]);

  const load = useCallback(async () => {
    if (!videoId) {
      return;
    }
    const db = await openDatabase();
    const rows = await commentsRepo.listForVideo(db, videoId);
    if (latestVideoRef.current !== videoId) {
      return; // the sheet moved to another video while this read was in flight
    }
    setComments(rows);
    requestAnimationFrame(() => {
      listRef.current?.scrollToEnd({ animated: false });
    });
  }, [videoId]);

  useEffect(() => {
    if (visible) {
      setEditingId(null);
      setDraft('');
      setTimed(true);
      setNowMs(getPositionMs?.() ?? null);
      void load();
    }
    // getPositionMs is read once per opening (the video is paused meanwhile).
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      appAlert(strings.commentTooLong);
      return;
    }
    setSubmitting(true);
    try {
      const db = await openDatabase();
      if (editingId != null) {
        await commentsRepo.updateComment(db, editingId, body);
      } else {
        await commentsRepo.addComment(db, videoId, body, timed ? nowMs : null);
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
    appAlert(strings.deleteCommentTitle, strings.deleteCommentBody, [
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
    appAlert(strings.comment, comment.body.slice(0, 80), [
      { text: strings.cancel, style: 'cancel' },
      { text: strings.edit, onPress: () => startEdit(comment) },
      { text: strings.delete, style: 'destructive', onPress: () => confirmDelete(comment) },
    ]);
  };

  return (
    <Sheet visible={visible} onClose={onClose} keyboardLift inline>
      <View ref={wrapRef} style={styles.flex}>
        <SheetHandle />
        <Text style={styles.title}>{strings.comments}</Text>
        {KEYBOARD_DEBUG && debugLog.length > 0 ? (
          <Text style={styles.debug}>{debugLog.join('\n')}</Text>
        ) : null}
        <ScrollView ref={listRef} style={styles.list} keyboardShouldPersistTaps="handled">
          {comments.length === 0 ? (
            <Text style={styles.empty}>{strings.commentHint}</Text>
          ) : (
            comments.map((comment) => (
              <Pressable
                key={comment.id}
                style={styles.commentRow}
                onPress={() => {
                  if (comment.position_ms != null && onSeek) {
                    onSeek(comment.position_ms);
                  }
                }}
                onLongPress={() => longPress(comment)}
                delayLongPress={350}
                accessibilityLabel={`${strings.comment}: ${comment.body.slice(0, 40)}`}
              >
                {comment.position_ms != null ? (
                  <Text style={styles.timeChip}>{formatNoteTime(comment.position_ms)}</Text>
                ) : null}
                <Text style={styles.commentBody}>{comment.body}</Text>
                <Text style={styles.commentDate}>{formatDateTimeArabic(comment.created_at)}</Text>
              </Pressable>
            ))
          )}
        </ScrollView>
        {editingId == null && nowMs != null ? (
          <Pressable
            onPress={() => setTimed((t) => !t)}
            style={styles.timedToggle}
            accessibilityRole="button"
            accessibilityLabel={timed ? strings.noteGeneral : strings.noteTapToTime}
          >
            <Text style={styles.timedToggleText}>
              {timed
                ? strings.noteAtTime.replace('%1', formatNoteTime(nowMs))
                : strings.noteGeneral}
            </Text>
          </Pressable>
        ) : null}
        <View style={styles.inputRow}>
          <TextInput
            ref={inputRef}
            style={styles.input}
            onFocus={() => {
              focusAtRef.current = Date.now();
              refocusedRef.current = false;
              note('input focus');
            }}
            onBlur={() => {
              const age = Date.now() - focusAtRef.current;
              note(`input blur +${age}ms`);
              // v7.0.11 — knocked out right after focusing (the reported
              // «الكيبورد يظهر ثم يختفي»): take the focus back, once.
              if (visibleRef.current && age < KNOCKOUT_MS && !refocusedRef.current) {
                refocusedRef.current = true;
                setTimeout(() => {
                  if (visibleRef.current) {
                    note('refocus');
                    inputRef.current?.focus();
                  }
                }, 60);
              }
            }}
            blurOnSubmit={false}
            value={draft}
            onChangeText={setDraft}
            placeholder={editingId != null ? strings.editComment : strings.commentPlaceholder}
            placeholderTextColor={colors.textSecondary}
            multiline
            maxLength={MAX_COMMENT_LENGTH}
            textAlignVertical="top"
          />
          <Pressable
            style={styles.sendButton}
            onPress={() => void submit()}
            disabled={!canSend}
            accessibilityRole="button"
            accessibilityLabel={strings.send}
          >
            {/* v6.8.2 — the send button rides the shared IconChip (follows
                «شكل خلفيات الأيقونات»); the paper plane flips under RTL so
                it points INTO the reading direction, and the editing state
                swaps it for a direction-neutral checkmark. */}
            <IconChip
              name={editingId != null ? 'checkmark' : 'send'}
              size={22}
              side={hitTarget}
              tint={canSend ? accent : colors.textSecondary}
              iconColor={canSend ? accent : colors.textSecondary}
              flipX={editingId == null}
            />
          </Pressable>
        </View>
        {showCounter ? (
          <Text style={styles.counter}>
            {draft.length} / {MAX_COMMENT_LENGTH}
          </Text>
        ) : null}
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
    includeFontPadding: false,
  },
  list: {
    // v7.0.11 — one fixed size: the list used to shrink the instant the field
    // was focused (380 → 180), a layout change in the very frame the keyboard
    // was opening. Nothing resizes on focus any more.
    maxHeight: 240,
    paddingHorizontal: spacing.lg,
    flexGrow: 0,
  },
  debug: {
    color: colors.textSecondary,
    fontSize: 10,
    textAlign: 'left',
    writingDirection: 'ltr',
    paddingHorizontal: spacing.lg,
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
  timedToggle: {
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  timedToggleText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    includeFontPadding: false,
  },
  commentBody: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    // v6.8.2 — pinned direction: the body reads right-to-left even if the
    // process started before the RTL preference applied.
    // Android maps 'right' to ALIGN_OPPOSITE, which under a forced RTL
    // paragraph lands on the LEFT. 'auto' = start = right for RTL text.
    textAlign: 'auto',
    writingDirection: 'rtl',
    // Deep-audit P2-1 — relative 1.5× line box, matching comments-history
    // and the other multi-line bodies (family-metric-safe under font swap).
    lineHeight: fontSizes.md * 1.5,
  },
  commentDate: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    marginTop: spacing.xs,
    // Android maps 'right' to ALIGN_OPPOSITE, which under a forced RTL
    // paragraph lands on the LEFT. 'auto' = start = right for RTL text.
    textAlign: 'auto',
    writingDirection: 'rtl',
    includeFontPadding: false,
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
    // v6.8.2 — 44 → 48 (unified with the send button) + symmetric padding.
    minHeight: hitTarget,
    maxHeight: 120,
    // The field must read as a field: tinted fill + a visible border (it was
    // white on the white sheet with a near-invisible hairline).
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    textAlign: 'right',
    writingDirection: 'rtl',
    // Deep-audit P2-1 — same vertical metrics as MoreSheet's rename field:
    // without this the input's line box is not font dependent.
    includeFontPadding: false,
  },
  sendButton: {
    width: hitTarget,
    height: hitTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  counter: {
    // v6.8.2 — appears only near the 2000 cap; hugs the INPUT's side (the
    // row's start edge) while the digits themselves stay LTR.
    color: colors.textTertiary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    alignSelf: 'flex-start',
    direction: 'ltr',
    marginTop: spacing.xs,
    marginHorizontal: spacing.lg,
    includeFontPadding: false,
  },
  cancelEdit: {
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  cancelEditText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    includeFontPadding: false,
  },
});
