import { useRouter } from 'expo-router';
import { appAlert } from '@/ui/appDialog';
import { useDecoyStore } from '@/state/decoyStore';
import { useLibraryStore } from '@/state/libraryStore';
import { useUiStore } from '@/state/uiStore';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { strings } from '@/ui/strings.ar';
import { tints } from '@/ui/theme';

/**
 * v3.0 — settings sub-page body: البيانات والحذف (reset watch history).
 */
export function DataGroup(): React.JSX.Element {
  const showToast = useUiStore((s) => s.showToast);
  const router = useRouter();
  const decoyActive = useDecoyStore((s) => s.active);

  const confirmReset = () => {
    appAlert(strings.resetWatchConfirmTitle, strings.resetWatchConfirmBody, [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.ok,
        style: 'destructive',
        onPress: () => {
          void (async () => {
            await useLibraryStore.getState().resetWatchHistory();
            showToast(strings.resetDoneToast);
          })();
        },
      },
    ]);
  };

  return (
    <>
      <SettingsSection title={strings.resetWatch}>
        <SettingRow
          icon="time-outline"
          /* v6.8 — the destructive red joins the icon (it wore the violet
             tint while the label read red — half a warning). */
          tint={tints.red}
          label={strings.resetWatch}
          variant="danger"
          onPress={confirmReset}
          last
        />
      </SettingsSection>
      {/* 8.3.0 — move the encrypted media to the neutral folder on the shared
          volume. Hidden-only: never offered inside a decoy session. */}
      {decoyActive ? null : (
        <SettingsSection title={strings.externalStorageRow}>
          <SettingRow
            icon="swap-horizontal-outline"
            tint={tints.violet}
            label={strings.externalStorageRow}
            hint={strings.externalStorageRowHint}
            variant="action"
            onPress={() => router.push('/settings/external-storage')}
            last
          />
        </SettingsSection>
      )}
      {/* 8.0.0 — review the parked originals; nothing is deleted without the
          user's choice. Not shown in a decoy session. */}
      {decoyActive ? null : (
        <SettingsSection title={strings.heldFilesRow}>
          <SettingRow
            icon="archive-outline"
            tint={tints.cyan}
            label={strings.heldFilesRow}
            hint={strings.heldFilesHint}
            variant="action"
            onPress={() => router.push('/held-files')}
            last
          />
        </SettingsSection>
      )}
    </>
  );
}
