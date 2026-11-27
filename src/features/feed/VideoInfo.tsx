import { StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { displayVideoName } from '@/domain/displayName';
import {
  playerColors as colors,
  fonts,
  fontSizes,
  radius,
  spacing,
  feedLayout,
  tints,
} from '@/ui/theme';

/**
 * v2.1 — bottom info block: folder chip ABOVE the video name, at the
 * bottom-START of the feed item (the RIGHT side under the RTL layout).
 * Both parts are individually toggleable from the settings.
 *
 * v2.2 — optional layout reports: VideoItem measures the block + chip
 * heights to raise the side action rail so its last action (المزيد) meets
 * the folder-name chip row exactly.
 *
 * v2.3.2 — the block sits a short hop above the progress bar
 * (feedLayout.infoBottomInset) instead of the old large clearance.
 *
 * v2.6 — `appOnly` renders a shield-checkmark chip next to the video name:
 * "هذا الفيديو خاص بالتطبيق" (file inside the app sandbox, invisible to
 * every other app, still plays here). Same pill height as the folder chip,
 * so the rail alignment reports stay valid.
 *
 * v6.7 — the raw filename is now a QUIET secondary line, not a bold
 * headline: 13px semiBold (was 15 bold), ONE line with a MIDDLE ellipsis
 * ("video-179…9676" instead of a wrapped two-line dump) and the technical
 * extension stripped via displayVideoName — the name reads as a caption,
 * not a log entry.
 *
 * v6.8 — the whole block rides higher (infoBottomInset 30) so the chips and
 * the name keep a clear band above the progress bar; the filename drops to
 * a dimmer 12px secondary caption.
 *
 * v7.4 — user review of the feed polish: the folder name and the video name
 * must sit on ONE alignment line — «على نفس الخط… وليس احدهم يتقدم الآخر».
 * The folder chip lost its pill and its LEADING icon (both pushed its text
 * ahead of the filename's inset): it is a plain text line now, flush with
 * the filename at the same distance from the screen edge, with the folder
 * glyph trailing after the text. The block also rides a little lower
 * (infoBottomInset 30 → 20). The side rail's last action still centers on
 * the folder-name row (VideoItem's railBottomAlignedToChip).
 */
type VideoInfoProps = {
  folderName: string | null;
  filename: string;
  showFolderChip: boolean;
  showFilename: boolean;
  /** v2.6: is_private badge — rendered whenever the info block renders. */
  appOnly?: boolean;
  /** prompt 6: the file is stored encrypted. */
  encrypted?: boolean;
  /** Height (dp) of the whole info block. */
  onBlockHeight?: (height: number) => void;
  /** Height (dp) of the folder chip, or null when it is not rendered. */
  onChipHeight?: (height: number | null) => void;
  /** Extra bottom offset so the block clears the floating nav capsule. */
  bottomLift?: number;
};

export function VideoInfo({
  folderName,
  filename,
  showFolderChip,
  showFilename,
  appOnly = false,
  encrypted = false,
  onBlockHeight,
  onChipHeight,
  bottomLift = 0,
}: VideoInfoProps): React.JSX.Element | null {
  // v6.10.x (V-10) — the app-only badge keeps the block alive when both
  // name toggles are off: the privacy chip must stay visible no matter
  // what the display settings hide (it used to vanish with them).
  if (!showFolderChip && !showFilename && !appOnly) {
    return null;
  }
  const showChip = showFolderChip && folderName != null;
  return (
    <View
      style={[styles.wrap, { bottom: feedLayout.infoBottomInset + bottomLift }]}
      pointerEvents="none"
      onLayout={onBlockHeight ? (e) => onBlockHeight(e.nativeEvent.layout.height) : undefined}
    >
      {showChip || appOnly ? (
        <View style={styles.chipRow}>
          {showChip ? (
            <View
              style={styles.folderChip}
              onLayout={onChipHeight ? (e) => onChipHeight(e.nativeEvent.layout.height) : undefined}
            >
              {/* v7.4 — text FIRST: the folder name starts at exactly the
                  filename's inset (neither name ahead of the other); the
                  glyph trails after the text. */}
              <Text numberOfLines={1} style={styles.folderText}>
                {folderName}
              </Text>
              <Icon name="folder" size={13} color={colors.textTertiary} />
            </View>
          ) : null}
          {appOnly ? (
            // Icon-only: a shield. (The words live in strings.makeAppOnly for
            // the menu and for screen readers.)
            <View style={styles.iconChip} accessible accessibilityLabel={strings.makeAppOnly}>
              <Icon name="shield-checkmark" size={15} color={colors.text} />
            </View>
          ) : null}
          {encrypted ? (
            // Icon-only: a lock on the green encryption color.
            <View
              style={[styles.iconChip, { backgroundColor: tints.green }]}
              accessible
              accessibilityLabel={strings.encryptedBadge}
            >
              <Icon name="lock-closed" size={15} color={colors.text} />
            </View>
          ) : null}
        </View>
      ) : null}
      {showFilename ? (
        <Text numberOfLines={1} ellipsizeMode="middle" style={styles.filename}>
          {displayVideoName(filename)}
        </Text>
      ) : null}
      {/* Chip absence must also be reported (e.g. folder name missing). */}
      {!showChip && !appOnly && onChipHeight ? (
        <View style={styles.chipProbe} onLayout={() => onChipHeight(null)} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    start: spacing.lg,
    end: feedLayout.actionsWidth + spacing.lg,
    bottom: feedLayout.infoBottomInset,
    alignItems: 'flex-start', // start side = the RIGHT under RTL
    gap: 6,
  },
  /** Zero-size probe that reports "no chip" without touching render flow. */
  chipProbe: {
    width: 0,
    height: 0,
  },
  folderChip: {
    // v7.4 — no pill, no padding: ANY inset here puts the folder name ahead
    // of the filename. A plain row keeps both name texts on one line.
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    maxWidth: '100%',
  },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
  },
  iconChip: {
    // Same height as the folder chip (15 glyph + 2x4 padding vs 12px text
    // line), so the row stays aligned.
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
  },
  folderText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    flexShrink: 1,
    includeFontPadding: false,
  },
  filename: {
    // v6.8 — 12px at 88% white: a quiet technical caption under the chips,
    // never competing with the folder badge (the v6.7 pass shrank it from
    // the old 15px bold headline; this finishes the demotion).
    color: 'rgba(255,255,255,0.88)',
    fontFamily: fonts.semiBold,
    fontSize: 12,
    includeFontPadding: false,
    textShadowColor: 'rgba(0,0,0,0.9)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
});
