import { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FolderCard } from '@/features/folders/FolderCard';
import { SyncProgressBar } from '@/features/sync/SyncProgressBar';
import {
  PSEUDO_ALL,
  PSEUDO_LIKED,
  computeFolderCounts,
  computePseudoCounts,
  useLibraryStore,
} from '@/state/libraryStore';
import { syncLibrary } from '@/services/mediaSync';
import { strings } from '@/ui/strings.ar';
import { useUiStore } from '@/state/uiStore';
import { colors, fonts, fontSizes, spacing } from '@/ui/theme';

/**
 * Folders screen (plan 6.3): grid of folder cards, first two pseudo-folders
 * (all videos + liked), sorted by unseen count desc then name. Pull-to-refresh
 * triggers a rescan. Empty library state with a rescan button.
 */
export default function FoldersTab() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const videos = useLibraryStore((s) => s.videos);
  const folders = useLibraryStore((s) => s.folders);
  const syncing = useLibraryStore((s) => s.syncing);
  const syncProgress = useLibraryStore((s) => s.syncProgress);
  const [rescanning, setRescanning] = useState(false);
  const showToast = useUiStore((s) => s.showToast);

  const folderCounts = useMemo(() => computeFolderCounts(videos), [videos]);
  const pseudo = useMemo(() => computePseudoCounts(videos), [videos]);

  const visibleFolders = useMemo(() => {
    const list: {
      id: string;
      title: string;
      counts: { total: number; unseen: number };
      variant: 'folder' | 'all' | 'liked';
    }[] = [
      {
        id: PSEUDO_ALL,
        title: strings.allVideos,
        counts: pseudo.all,
        variant: 'all',
      },
      {
        id: PSEUDO_LIKED,
        title: strings.liked,
        counts: pseudo.liked,
        variant: 'liked',
      },
    ];
    const real = Array.from(folders.values())
      .map((f) => ({ folder: f, counts: folderCounts[f.id] ?? { total: 0, unseen: 0 } }))
      .filter((entry) => entry.counts.total > 0) // zero non-missing videos -> hidden
      .map((entry) => ({
        id: entry.folder.id,
        title: entry.folder.display_name,
        counts: entry.counts,
        variant: 'folder' as const,
      }));
    real.sort((a, b) => {
      if (b.counts.unseen !== a.counts.unseen) {
        return b.counts.unseen - a.counts.unseen;
      }
      return a.title.localeCompare(b.title, 'ar');
    });
    return [...list, ...real];
  }, [folders, folderCounts, pseudo]);

  const rescan = useCallback(async () => {
    setRescanning(true);
    const outcome = await syncLibrary({ manual: true });
    setRescanning(false);
    // F18: a failed scan must not stay silent here either.
    if (outcome.status === 'failed') {
      showToast(`${strings.syncFailedToast} (${outcome.error.message})`);
    } else if (outcome.status === 'skipped' && outcome.reason === 'busy') {
      showToast(strings.syncBusyToast);
    }
  }, [showToast]);

  const isEmpty = videos.size === 0;

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.md }]}>
      <View style={styles.headerRow}>
        <Text style={styles.header}>{strings.foldersTitle}</Text>
        {syncing ? (
          <Text style={styles.syncingText}>
            {strings.rescaning} {syncProgress != null ? `(${syncProgress})` : ''}
          </Text>
        ) : null}
      </View>
      {/* Scan progress (Phase 3): indeterminate bar under the header; the
          text above carries the live found-count. */}
      <SyncProgressBar style={styles.syncBar} />
      {isEmpty ? (
        <ScrollView
          contentContainerStyle={styles.emptyWrap}
          refreshControl={
            <RefreshControl
              refreshing={rescanning}
              onRefresh={() => void rescan()}
              tintColor={colors.textSecondary}
            />
          }
        >
          <Text style={styles.emptyTitle}>{strings.emptyLibrary}</Text>
          <Text style={styles.emptyBody}>{strings.emptyLibraryHint}</Text>
          <Pressable style={styles.rescanButton} onPress={() => void rescan()}>
            <Text style={styles.rescanText}>{strings.rescan}</Text>
          </Pressable>
        </ScrollView>
      ) : (
        <ScrollView
          contentContainerStyle={styles.gridWrap}
          refreshControl={
            <RefreshControl
              refreshing={rescanning}
              onRefresh={() => void rescan()}
              tintColor={colors.textSecondary}
            />
          }
        >
          <View style={styles.grid}>
            {visibleFolders.map((entry) => (
              <View key={entry.id} style={styles.cell}>
                <FolderCard
                  title={entry.title}
                  counts={entry.counts}
                  variant={entry.variant}
                  onPress={() => {
                    if (entry.id === PSEUDO_ALL) {
                      // Pseudo folder for the general feed = home tab.
                      router.push('/');
                    } else if (entry.id === PSEUDO_LIKED) {
                      router.push('/feed/liked');
                    } else {
                      router.push(`/folder/${entry.id}`);
                    }
                  }}
                />
              </View>
            ))}
          </View>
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
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
  },
  header: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.title,
  },
  syncingText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
  },
  syncBar: {
    marginHorizontal: spacing.lg,
  },
  gridWrap: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  cell: {
    width: '47.5%',
    flexGrow: 1,
  },
  emptyWrap: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xxl,
    gap: spacing.md,
  },
  emptyTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xl,
    textAlign: 'center',
  },
  emptyBody: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    textAlign: 'center',
  },
  rescanButton: {
    backgroundColor: colors.elevated,
    borderRadius: 12,
    paddingHorizontal: spacing.xl,
    minHeight: 48,
    justifyContent: 'center',
    marginTop: spacing.sm,
  },
  rescanText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
});
