import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { useUiStore } from '@/state/uiStore';
import { useFacadeStore } from '@/state/facadeStore';
import { useSettingsStore } from '@/state/settingsStore';
import { loadFacadeEnabled, saveFacadeEnabled } from '@/services/facadeSettings';
import { hasCustomFacadeKey } from '@/services/facadeKey';
import { DEFAULT_FACADE_KEY } from '@/domain/facadeKeyRules';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, spacing, tints } from '@/ui/theme';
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
  // The key shown in the instructions is the LIVE one: the default only while
  // no custom key is set. It can never go stale in the copy.
  const [customKey, setCustomKey] = useState(false);
  useEffect(() => {
    void hasCustomFacadeKey().then(setCustomKey);
  }, []);
  const facadeOn = useFacadeStore((s) => s.enabled);
  const lockReady = useSettingsStore((s) => s.appLockEnabled && s.appLockMethod != null);
  useEffect(() => {
    void loadFacadeEnabled();
  }, []);

  const keyLabel = customKey ? strings.facadeHowOwnKey : DEFAULT_FACADE_KEY;
  const howSteps = [
    strings.facadeHowKey(keyLabel),
    strings.facadeHowCalculator(keyLabel),
    strings.facadeHowNotes(keyLabel),
    strings.facadeHowWeather(keyLabel),
  ];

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
        ? howSteps.map(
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
