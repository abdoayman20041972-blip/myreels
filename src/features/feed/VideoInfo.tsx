import { StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/ui/Icon';
import { colors, fonts, fontSizes, radius, spacing, feedLayout } from '@/ui/theme';

/**
 * v2.1 — bottom info block: folder chip ABOVE the video name, at the
 * bottom-START of the feed item (the RIGHT side under the RTL layout).
 * Both parts are individually toggleable from the settings.
 */
type VideoInfoProps = {
  folderName: string | null;
  filename: string;
  showFolderChip: boolean;
  showFilename: boolean;
};

export function VideoInfo({
  folderName,
  filename,
  showFolderChip,
  showFilename,
}: VideoInfoProps): React.JSX.Element | null {
  if (!showFolderChip && !showFilename) {
    return null;
  }
  return (
    <View style={styles.wrap} pointerEvents="none">
      {showFolderChip && folderName ? (
        <View style={styles.folderChip}>
          <Icon name="folder" size={14} color={colors.text} />
          <Text numberOfLines={1} style={styles.folderText}>
            {folderName}
          </Text>
        </View>
      ) : null}
      {showFilename ? (
        <Text numberOfLines={2} style={styles.filename}>
          {filename}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    start: spacing.lg,
    end: feedLayout.actionsWidth + spacing.lg,
    bottom: feedLayout.bottomBarClearance + 12,
    alignItems: 'flex-start', // start side = the RIGHT under RTL
    gap: 6,
  },
  folderChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    maxWidth: '100%',
  },
  folderText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    flexShrink: 1,
  },
  filename: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 15,
    textShadowColor: 'rgba(0,0,0,0.9)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
});
