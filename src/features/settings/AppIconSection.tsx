import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { useUiStore } from '@/state/uiStore';
import { useFacadeStore } from '@/state/facadeStore';
import { useSettingsStore } from '@/state/settingsStore';
import { loadFacadeEnabled, saveFacadeEnabled } from '@/services/facadeSettings';
import { strings } from '@/ui/strings.ar';
import { tints } from '@/ui/theme';
import { colors, fonts, fontSizes, spacing } from '@/ui/theme';
import { getAppIcon, isAppIconSupported, setAppIcon, type AppIconKey } from '@/services/appIcon';

const OPTIONS: {
  key: AppIconKey;
  label: string;
  icon: 'apps-outline' | 'calculator-outline' | 'document-text-outline' | 'partly-sunny-outline';
}[] = [
  { key: 'default', label: strings.appIconDefault, icon: 'apps-outline' },
  { key: 'calculator', label: strings.appIconCalculator, icon: 'calculator-outline' },
  { key: 'notes', label: strings.appIconNotes, icon: 'document-text-outline' },
  { key: 'weather', label: strings.appIconWeather, icon: 'partly-sunny-outline' },
];

/** Prompt 8: home-screen icon + name only (calculator / notes / weather / original). */
export function AppIconSection(): React.JSX.Element {
  const showToast = useUiStore((s) => s.showToast);
  const supported = isAppIconSupported();
  const [current, setCurrent] = useState<AppIconKey>(() => getAppIcon());
  const facadeOn = useFacadeStore((s) => s.enabled);
  const lockReady = useSettingsStore((s) => s.appLockEnabled && s.appLockMethod != null);
  useEffect(() => {
    void loadFacadeEnabled();
  }, []);

  const choose = (key: AppIconKey): void => {
    if (key === current) {
      return;
    }
    if (setAppIcon(key)) {
      setCurrent(key);
      showToast(strings.appIconChangedToast);
    } else {
      showToast(strings.appIconFailedToast);
    }
  };

  return (
    <SettingsSection title={strings.appIconSection}>
      {OPTIONS.map((o) => (
        <SettingRow
          key={o.key}
          icon={o.icon}
          tint={tints.violet}
          label={o.label}
          variant="action"
          valueText={current === o.key ? strings.appIconCurrent : undefined}
          onPress={supported ? () => choose(o.key) : undefined}
          matchHintHeight
        />
      ))}
      <SettingRow
        icon="shield-checkmark-outline"
        tint={tints.violet}
        label={strings.facadeToggle}
        hint={lockReady ? strings.facadeToggleHint : strings.facadeNeedsLock}
        variant="switch"
        value={facadeOn && lockReady}
        onValueChange={lockReady ? (on) => void saveFacadeEnabled(on) : undefined}
      />
      {facadeOn && lockReady
        ? [strings.facadeHowCalculator, strings.facadeHowNotes, strings.facadeHowWeather].map(
            (t) => (
              <Text
                key={t}
                style={{
                  color: colors.textSecondary,
                  fontFamily: fonts.regular,
                  fontSize: fontSizes.xs,
                  paddingHorizontal: spacing.md,
                  paddingBottom: spacing.xs,
                }}
              >
                {t}
              </Text>
            ),
          )
        : null}
      <Text
        style={{
          color: colors.textSecondary,
          fontFamily: fonts.regular,
          fontSize: fontSizes.xs,
          padding: spacing.md,
        }}
      >
        {supported ? strings.appIconNote : strings.appIconUnsupported}
      </Text>
    </SettingsSection>
  );
}
