import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { File } from 'expo-file-system';
import { useRouter } from 'expo-router';
import { useLibraryStore } from '@/state/libraryStore';
import { useUiStore } from '@/state/uiStore';
import { formatBytes } from '@/domain/spaceAnalyzer';
import {
  ENCRYPTION_LIST_CAP,
  classifyEncryption,
  type EncryptionRow,
  type NotEncryptedReason,
} from '@/domain/encryptionStatus';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, radius, softShadow, spacing } from '@/ui/theme';

/**
 * 8.0.4 — «مشفّر X من Y» plus the list of app-only videos that are NOT
 * encrypted yet, with the reason. DISPLAY AND READ ONLY: it reads the library
 * store and file sizes; tapping a row only opens that video in the feed (same
 * as the duplicates screen). It imports nothing that encrypts or writes.
 */

const REASON_LABEL: Record<NotEncryptedReason, string> = {
  'over-limit': strings.encryptionReasonOverLimit,
  'unknown-size': strings.encryptionReasonUnknownSize,
  pending: strings.encryptionReasonPending,
};

/** Same size source as the sweep (the file on disk); null when it cannot be read. */
export function readFileSizeOrNull(row: EncryptionRow): number | null {
  try {
    return new File(row.uri).size ?? null;
  } catch {
    return null;
  }
}

export function EncryptionStatusCard({
  limit,
  sizeOf = readFileSizeOrNull,
}: {
  /** The auto-encrypt size limit in bytes; null while it loads. */
  limit: number | null;
  sizeOf?: (row: EncryptionRow) => number | null;
}): React.JSX.Element | null {
  const router = useRouter();
  const videos = useLibraryStore((s) => s.videos);
  const showToast = useUiStore((s) => s.showToast);
  const status = useMemo(
    () => (limit == null ? null : classifyEncryption(videos.values(), limit, sizeOf)),
    [videos, limit, sizeOf],
  );
  if (!status) {
    return null;
  }
  const shown = status.notEncrypted.slice(0, ENCRYPTION_LIST_CAP);
  const more = status.notEncrypted.length - shown.length;

  const open = (id: string, folderId: string): void => {
    // The row may have changed since the list was drawn: never navigate on a stale one.
    const v = useLibraryStore.getState().videos.get(id);
    if (!v || v.is_missing === 1 || v.is_hidden === 1) {
      showToast(strings.encryptionVideoGone);
      return;
    }
    router.push(`/feed/${folderId}?startVideoId=${id}`);
  };

  return (
    <View style={styles.card} testID="encryption-status">
      <Text style={styles.line} testID="encryption-status-line">
        {status.total === 0
          ? strings.encryptionStatusNone
          : strings
              .encryptionStatusLine.replace('%1', String(status.encrypted))
              .replace('%2', String(status.total))}
      </Text>
      {status.total > 0 && status.notEncrypted.length === 0 ? (
        <Text style={styles.note}>{strings.encryptionStatusAll}</Text>
      ) : null}
      {status.notEncrypted.length > 0 ? (
        <>
          <Text style={styles.listTitle}>
            {strings.encryptionStatusListTitle.replace('%1', String(status.notEncrypted.length))}
          </Text>
          {shown.map((item) => (
            <Pressable
              key={item.id}
              style={styles.row}
              onPress={() => open(item.id, item.folderId)}
              accessibilityRole="button"
              testID={`encryption-row-${item.id}`}
            >
              <View style={styles.rowText}>
                <Text style={styles.rowName} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.rowMeta}>
                  {item.sizeBytes != null ? `${formatBytes(item.sizeBytes)} · ` : ''}
                  {REASON_LABEL[item.reason]}
                </Text>
              </View>
            </Pressable>
          ))}
          {more > 0 ? (
            <Text style={styles.note}>{strings.encryptionStatusMore.replace('%1', String(more))}</Text>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.lg,
    gap: spacing.sm,
    ...softShadow,
  },
  line: { color: colors.text, fontFamily: fonts.bold, fontSize: fontSizes.lg },
  listTitle: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: fontSizes.sm },
  note: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: fontSizes.sm },
  row: { minHeight: 48, justifyContent: 'center' },
  rowText: { gap: 2 },
  rowName: { color: colors.text, fontFamily: fonts.semiBold, fontSize: fontSizes.md },
  rowMeta: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: fontSizes.sm },
});
