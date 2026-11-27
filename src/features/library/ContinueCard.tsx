import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { getThumbnail } from '@/services/thumbnails';
import { EncryptedThumb } from '@/ui/EncryptedThumb';
import { displayVideoName } from '@/domain/displayName';
import { startedFraction } from '@/domain/continueWatching';
import type { VideoRow } from '@/data/types';
import { colors, fonts, fontSizes, radius, softShadow, spacing } from '@/ui/theme';

/** «أكمل المشاهدة»: the last video left midway — thumbnail, progress bar,
 *  and a signature-color play button. The caller hides it when null. */
export function ContinueCard({
  video,
  onPress,
}: {
  video: VideoRow;
  onPress: () => void;
}): React.JSX.Element {
  const accent = useAccent();
  const [thumb, setThumb] = useState<string | null>(null);
  useEffect(() => {
    if (video.is_encrypted === 1) {
      return undefined; // encrypted rows show the lock placeholder, never a frame
    }
    let alive = true;
    getThumbnail(video.id, video.uri)
      .then((u) => {
        if (alive) {
          setThumb(u);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [video.id, video.uri, video.is_encrypted]);
  const fraction = startedFraction(video) ?? 0;
  return (
    <Pressable
      style={styles.card}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${strings.continueWatching}: ${displayVideoName(video.custom_name ?? video.filename)}`}
    >
      <View style={styles.thumbBox}>
        {video.is_encrypted === 1 ? (
          <EncryptedThumb videoId={video.id} encUri={video.uri} />
        ) : thumb ? (
          <Image source={{ uri: thumb }} style={styles.thumb} resizeMode="cover" />
        ) : null}
      </View>
      <View style={styles.body}>
        <Text style={styles.kicker}>{strings.continueWatching}</Text>
        <Text style={styles.name} numberOfLines={1} ellipsizeMode="middle">
          {displayVideoName(video.custom_name ?? video.filename)}
        </Text>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.round(fraction * 100)}%`, backgroundColor: accent }]} />
        </View>
      </View>
      <View style={[styles.play, { backgroundColor: accent }]}>
        <Icon name="play" size={20} color={colors.onAccent} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.md,
    marginBottom: spacing.lg,
    ...softShadow,
  },
  thumbBox: {
    width: 72,
    height: 72,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: colors.elevated,
  },
  thumb: { width: '100%', height: '100%' },
  body: { flex: 1, gap: 6 },
  kicker: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    includeFontPadding: false,
  },
  name: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
    includeFontPadding: false,
  },
  track: {
    direction: 'rtl',
    height: 5,
    borderRadius: 999,
    backgroundColor: colors.elevated,
    overflow: 'hidden',
    flexDirection: 'row',
  },
  fill: { height: '100%' },
  play: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
