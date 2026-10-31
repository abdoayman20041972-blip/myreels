import { useCallback, useEffect, useMemo } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { VideoGrid } from '@/features/folders/VideoGrid';
import { isInHiddenFolder } from '@/domain/visibility';
import { useLibraryStore } from '@/state/libraryStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, hitTarget, spacing } from '@/ui/theme';

/**
 * v2.1 — the hidden folder screen.
 *
 * - Reached from the folders tab (pseudo card) or the settings action row;
 *   both go through useHiddenAccess, which enforces the password gate.
 * - Guard: if a password exists but the session is not unlocked, bounce back
 *   to the folders tab (covers deep links / state loss).
 * - Leaving the screen (pop) re-locks the session — but merely pushing the
 *   feed on top does NOT (so returning from a video keeps you inside).
 * - Long-press a video to un-hide it (back to the library).
 */
export default function HiddenFolderScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const videos = useLibraryStore((s) => s.videos);
  const commentCounts = useLibraryStore((s) => s.commentCounts);
  const showToast = useUiStore((s) => s.showToast);
  const hiddenHasPassword = useSettingsStore((s) => s.hiddenPwHash != null);
  const hiddenUnlocked = useUiStore((s) => s.hiddenUnlocked);
  const allowed = !hiddenHasPassword || hiddenUnlocked;

  // Bounce back when the session is not unlocked (password set).
  useFocusEffect(
    useCallback(() => {
      if (!allowed) {
        router.replace('/(tabs)/folders');
      }
    }, [allowed, router]),
  );

  // Pop (leaving the screen) -> relock the session. Plain unmount effect on
  // purpose: a useFocusEffect cleanup would also fire when the feed is pushed
  // on top, kicking the user out on return.
  useEffect(
    () => () => {
      useUiStore.getState().setHiddenUnlocked(false);
    },
    [],
  );

  const hiddenVideos = useMemo(() => {
    const list = [];
    for (const v of videos.values()) {
      if (isInHiddenFolder(v)) {
        list.push(v);
      }
    }
    list.sort((a, b) => b.file_created_at - a.file_created_at);
    return list;
  }, [videos]);

  const unhide = (videoId: string) => {
    const v = videos.get(videoId);
    if (!v) {
      return;
    }
    Alert.alert(strings.unhide, v.filename, [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.ok,
        onPress: () => {
          void useLibraryStore.getState().setVideoHidden(videoId, false).then((outcome) => {
            if (outcome === 'ok') {
              showToast(strings.unhiddenToast);
            } else if (outcome === 'no-permission') {
              showToast(strings.unhideNoPermissionToast);
            } else if (outcome !== 'no-op') {
              showToast(strings.unhideFailedToast);
            }
          });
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
          <Icon name="chevron-back" size={28} color={colors.text} />
        </Pressable>
        <View style={styles.headerInfo}>
          <Text style={styles.title} numberOfLines={1}>
            {strings.hiddenFolder}
          </Text>
          <Text style={styles.subtitle}>
            {hiddenVideos.length} {strings.videosCount}
          </Text>
        </View>
        <Icon name="lock-closed" size={22} color={colors.textSecondary} />
      </View>

      {hiddenVideos.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Icon name="lock-closed-outline" size={48} color={colors.textSecondary} />
          <Text style={styles.emptyText}>{strings.hiddenEmpty}</Text>
          <Text style={styles.noteText}>{strings.hiddenNote}</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.gridWrap}>
          <VideoGrid
            videos={hiddenVideos}
            commentCounts={commentCounts}
            onVideoPress={(videoId) => router.push(`/feed/hidden?startVideoId=${videoId}`)}
            onVideoLongPress={unhide}
          />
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
    marginLeft: -spacing.md, // visually align the glyph, keep the 48dp target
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
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
  },
  gridWrap: {
    padding: spacing.sm,
    paddingBottom: spacing.xxl,
  },
  emptyWrap: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xxl,
    gap: spacing.md,
  },
  emptyText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.lg,
    textAlign: 'center',
  },
  noteText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    textAlign: 'center',
  },
});
