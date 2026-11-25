import { appAlert } from '@/ui/appDialog';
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
    </>
  );
}
