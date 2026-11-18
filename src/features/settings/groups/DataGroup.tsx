import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { useLibraryStore } from '@/state/libraryStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { openDatabase } from '@/data/db';
import { SETTINGS_KEYS, getSetting } from '@/data/settingsRepo';
import { strings } from '@/ui/strings.ar';
import { tints } from '@/ui/theme';

/**
 * v3.0 — settings sub-page body: البيانات والحذف (reset watch history,
 * daily auto-delete of watched videos, last-run info).
 */
export function DataGroup(): React.JSX.Element {
  const showToast = useUiStore((s) => s.showToast);
  const dailyDeleteEnabled = useSettingsStore((s) => s.dailyDeleteEnabled);
  const setDailyDeleteEnabled = useSettingsStore((s) => s.setDailyDeleteEnabled);
  const [lastDailyDelete, setLastDailyDelete] = useState<string | null>(null);

  // v2.2 — when the daily auto-delete last ran (info row).
  useEffect(() => {
    void (async () => {
      const db = await openDatabase();
      const raw = await getSetting(db, SETTINGS_KEYS.lastDailyDeleteAt);
      if (!raw) {
        setLastDailyDelete(null);
        return;
      }
      const [y, m, d] = raw.split('-').map(Number);
      setLastDailyDelete(
        Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d)
          ? new Date(y, m - 1, d).toLocaleDateString('ar')
          : raw,
      );
    })();
  }, [dailyDeleteEnabled]);

  const confirmReset = () => {
    Alert.alert(strings.resetWatchConfirmTitle, strings.resetWatchConfirmBody, [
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

  // ── v2.2 — daily auto-delete toggle: destructive, so it needs an explicit
  // confirmation the first time it is turned on.
  const toggleDailyDelete = (next: boolean) => {
    if (!next) {
      void setDailyDeleteEnabled(false);
      return;
    }
    Alert.alert(strings.dailyDeleteConfirmTitle, strings.dailyDeleteConfirmBody, [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.confirm,
        style: 'destructive',
        onPress: () => {
          void setDailyDeleteEnabled(true);
          showToast(strings.dailyDeleteOnToast);
        },
      },
    ]);
  };

  return (
    <>
      <SettingsSection title={strings.deleteVideosSection}>
        {/* v6.8.1 — hint-free switch row; padded to the height/label offset
            of the live-value row below (the last-run date). */}
        <SettingRow
          icon="trash-outline"
          tint={tints.red}
          label={strings.dailyDeleteSetting}
          variant="switch"
          value={dailyDeleteEnabled}
          onValueChange={toggleDailyDelete}
          matchHintHeight
        />
        <SettingRow
          icon="calendar-clear-outline"
          tint={tints.amber}
          label={strings.lastDailyDelete}
          hint={lastDailyDelete ?? strings.never}
          last
        />
      </SettingsSection>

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
