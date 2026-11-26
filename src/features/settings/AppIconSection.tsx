import { useState } from 'react';
import { Text } from 'react-native';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { useUiStore } from '@/state/uiStore';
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
