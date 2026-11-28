import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { ColorSwatches } from '@/features/settings/ColorSwatches';
import { useSettingsStore } from '@/state/settingsStore';
import { SettingRow } from '@/features/settings/SettingRow';
import { Paths } from 'expo-file-system';
import { usedFraction } from '@/domain/storageUsage';
import { useUiStore } from '@/state/uiStore';
import { shareErrorLog } from '@/ui/errorLog';
import { strings } from '@/ui/strings.ar';
import { Icon, type IconName } from '@/ui/Icon';
import { IconChip } from '@/ui/IconChip';
import { useDecoyStore } from '@/state/decoyStore';
import {
  heroGradient,
  overlay,
  colors,
  fonts,
  fontSizes,
  radius,
  softShadow,
  spacing,
  tints,
} from '@/ui/theme';

/**
 * Settings — v6.2 RADICAL REDESIGN (the v6.1 pass only recolored rows; the
 * user wanted a structural change, so the structure moved):
 *
 * - a full-bleed GRADIENT hero (the brand ramp) carrying the app mark, the
 *   name and a version chip,
 * - the groups index as a TWO-COLUMN TILE GRID (dashboard style) — big
 *   tinted icon chips, title, elevation, press feedback — instead of the
 *   endless single-column list,
 * - the about/diagnostics block as cards at the bottom.
 *
 * v6.8.1 — the hero's stats row (three GlassStat cards) is GONE: the same
 * numbers live in المكتبة settings, and the hero now leads with the brand
 * alone. The tile hints retired with the settings-wide hint purge.
 */
export default function SettingsTab() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const decoyActive = useDecoyStore((s) => s.active);
  const showToast = useUiStore((s) => s.showToast);
  // v5.6 — read the version eagerly in the state initializer: the old
  // effect flashed «1.0.0» for one frame before Constants resolved.
  const accentColor = useSettingsStore((s) => s.accentColor);
  const setAccentColor = useSettingsStore((s) => s.setAccentColor);
  const [storageUsed] = useState(() => {
    try {
      return usedFraction(Paths.totalDiskSpace, Paths.availableDiskSpace);
    } catch {
      return null;
    }
  });
  const [aboutVersion] = useState(() => Constants.expoConfig?.version ?? '1.0.0');

  return (
    <ScrollView
      style={styles.root}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        /* v6.8 retired the FLOATING tab bar for the DOCKED merged bar (in
           the layout flow — nothing renders under it anymore), so the old
           insets.bottom + 160 clearance for the floating pill left a huge
           dead zone under «حول التطبيق». Deep-audit P2-4: plain breathing
           room now, same as the [group] sub-pages' xxl convention. */
        paddingBottom: spacing.xxl,
      }}
    >
      {/* ── v6.2 — gradient hero: the brand ramp, full bleed ── */}
      <View style={[styles.heroWrap, { paddingTop: insets.top + 18 }]}>
        <LinearGradient
          colors={[...heroGradient]}
          start={{ x: 0.05, y: 0 }}
          end={{ x: 0.95, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        {/* v6.7 — BALANCED HERO. v6.10.2 (S-05) — the [mark + name] group
            is ONE LTR row (the RTL engine used to flip it and park the R
            mark AFTER the Latin name), and the version chip moved OUT to
            its own line under the row, centered on the hero's axis — so
            the mark centers on «My Reels» alone, not on name+chip. */}
        <View style={styles.heroRow} testID="hero-row">
          <Text style={styles.heroTitle}>{strings.appName}</Text>
        </View>
        <View style={styles.protectedChip}>
          <Text style={styles.protectedChipText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            {strings.vaultProtectedTitle}
          </Text>
        </View>
        {storageUsed != null ? (
          <View style={styles.storageWrap}>
            <Text style={styles.storageText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              {strings.storageUsedLabel} {Math.round(storageUsed * 100)}%
            </Text>
            <View style={styles.storageTrack}>
              <View style={[styles.storageFill, { width: `${Math.round(storageUsed * 100)}%`, backgroundColor: colors.accent }]} />
            </View>
          </View>
        ) : null}
        <View style={styles.versionChip} testID="hero-version-chip">
          <Text style={styles.versionChipText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            {strings.versionLabel} {aboutVersion}
          </Text>
        </View>
      </View>

      {/* Design phase 4 — the signature color card (three circles). */}
      <View style={styles.accentCard}>
        <Text style={styles.accentTitle}>{strings.accentColor}</Text>
        <ColorSwatches selected={accentColor} onSelect={(hex) => void setAccentColor(hex)} />
      </View>

      {/* ── groups index: a two-column tile grid, one tap deep ──
       *
       * v6.5 — RESTRUCTURED (the «إعادة هيكلة للإعدادات» request): tiles
       * ordered by how often a user actually reaches for them — playback
       * first, then the appearance/customization hub, the NEW search group,
       * privacy, gestures, library, stats, data. Comments stays a row-tile
       * at the tail. */}
      <Text style={styles.sectionTitle}>{strings.settingsGroupsSection}</Text>
      <View style={styles.grid}>
        <Tile
          icon="play-circle-outline"
          tint={tints.cyan}
          label={strings.playbackSection}
          onPress={() => router.push('/settings/playback')}
        />
        <Tile
          icon="color-palette-outline"
          tint={tints.pink}
          label={strings.settingsAppearance}
          onPress={() => router.push('/settings/appearance')}
        />
        <Tile
          icon="search"
          tint={tints.cyan}
          label={strings.searchSection}
          onPress={() => router.push('/settings/search')}
        />
        <Tile
          icon="shield-checkmark-outline"
          tint={tints.green}
          label={strings.privacySecurity}
          onPress={() => router.push('/settings/privacy')}
        />
        <Tile
          icon="hand-left-outline"
          tint={tints.amber}
          label={strings.gesturesSection}
          onPress={() => router.push('/settings/gestures')}
        />
        <Tile
          icon="folder-open-outline"
          tint={tints.blue}
          label={strings.librarySection}
          onPress={() => router.push('/settings/library')}
        />
        <Tile
          icon="bar-chart-outline"
          tint={tints.violet}
          label={strings.watchStatsSection}
          onPress={() => router.push('/settings/stats')}
        />
        <Tile
          icon="albums-outline"
          tint={tints.cyan}
          label={strings.folderOrderTitle}
          onPress={() => router.push('/settings/folders')}
        />
        <Tile
          icon="copy-outline"
          tint={tints.violet}
          label={strings.dupTitle}
          onPress={() => router.push('/settings/duplicates')}
        />
        {decoyActive ? null : (
          <Tile
            icon="lock-closed-outline"
            tint={tints.green}
            label={strings.encryptionTitle}
            onPress={() => router.push('/settings/encryption')}
          />
        )}
        <Tile
          icon="trash-bin-outline"
          tint={tints.pink}
          label={strings.trashTitle}
          onPress={() => router.push('/settings/trash')}
        />
        <Tile
          icon="pie-chart-outline"
          tint={tints.cyan}
          label={strings.spaceAnalyzerTitle}
          onPress={() => router.push('/settings/storage')}
        />
        <Tile
          icon="server-outline"
          tint={tints.red}
          label={strings.dataSection}
          onPress={() => router.push('/settings/data')}
        />
        <Tile
          icon="chatbubbles-outline"
          tint={tints.pink}
          label={strings.myCommentsSection}
          onPress={() => router.push('/comments-history')}
        />
      </View>

      {/* ── حول ───────────────────────────────────────────────────
       * v6.5.2 — the version row was retired here (it duplicated the hero
       * chip verbatim). v6.10.2 (S-01) — the section finally LEADS
       * somewhere: «عن My Reels» opens the real About page
       * (/settings/about: identity card, privacy promises, license), and
       * «إرسال سجل الأخطاء» stays for one-tap access during a crash. */}
      <SettingsSection>
        <SettingRow
          icon="information-circle-outline"
          tint={tints.blue}
          label={strings.aboutAppRow}
          hint={`${strings.versionLabel} ${aboutVersion}`}
          variant="action"
          onPress={() => router.push('/settings/about')}
        />
        {/* v5.6 — the shareable diagnostic log was reachable only from the
            crash screen; a row here lets the user send it for ANY issue. */}
        <SettingRow
          icon="bug-outline"
          tint={tints.amber}
          label={strings.sendErrorLog}
          variant="action"
          onPress={() => {
            // v6.10.2 (S-11) — three outcomes: only a truly EMPTY log says
            // «لا يوجد سجل»; a failed share says so honestly.
            void shareErrorLog().then((result) => {
              if (result === 'empty') {
                showToast(strings.errorLogEmptyToast);
              } else if (result === 'unavailable') {
                showToast(strings.errorLogShareFailedToast);
              }
            });
          }}
          last
        />
      </SettingsSection>
    </ScrollView>
  );
}

/** v6.2 — one dashboard tile of the groups grid. v6.8.1 — hint-free: the
 *  tile is the icon + label alone (same silhouette for every tile). */
function Tile({
  icon,
  tint,
  label,
  onPress,
}: {
  icon: IconName;
  tint: string;
  label: string;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Pressable
      style={({ pressed }) => [styles.tile, pressed && styles.tilePressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {/* v6.5 — the shared IconChip follows the «شكل خلفيات الأيقونات»
          appearance setting. */}
      <IconChip name={icon} size={20} side={40} tint={tint} />
      <Text style={styles.tileLabel} numberOfLines={1}>
        {label}
      </Text>
      <Icon name="chevron-back" size={18} color={colors.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  // ── hero ──
  heroWrap: {
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    borderRadius: radius.card + 6,
    overflow: 'hidden',
    paddingBottom: spacing.md,
    ...softShadow,
  },
  heroRow: {
    flexDirection: 'row',
    // v6.10.2 (S-05) — LTR: the Latin name + its mark read left-to-right,
    // so the R lands BEFORE «My Reels» (visual left) instead of being
    // mirrored to the far side by the page's RTL direction.
    direction: 'ltr',
    alignItems: 'center',
    // v6.7 — the mark + name group centers as a whole: a balanced,
    // symmetric hero instead of everything hugging the start edge.
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
  },
  heroTitle: {
    // 8.0.2 — white on the old violet/pink/amber gradient, bold like the pill.
    color: overlay.white,
    fontFamily: fonts.bold,
    fontSize: 27,
    letterSpacing: 0.2,
    textAlign: 'center',
  },
  storageWrap: {
    marginHorizontal: spacing.xl,
    marginBottom: 10,
    gap: 6,
    direction: 'ltr',
    // Review C1: dark glass backing so the white label and the track read on
    // the pink and amber parts of the gradient.
    backgroundColor: overlay.dim,
    borderRadius: radius.card,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  storageTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: overlay.ringSoft,
    overflow: 'hidden',
  },
  storageFill: { height: '100%', borderRadius: 999 },
  protectedChip: {
    alignSelf: 'center',
    // 8.0.2 — the same white glass family as the title, instead of the lime
    // accent chip.
    // Review C1: DARK glass (like the version chip), white text on it stays
    // readable on the pink and amber parts of the gradient.
    backgroundColor: overlay.dim,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: overlay.ringSoft,
    borderRadius: radius.pill,
    maxWidth: '90%',
    paddingHorizontal: 14,
    paddingVertical: 6,
    // 8.0.2 — more air between the title and the pill.
    marginTop: 14,
    marginBottom: 12,
  },
  protectedChipText: {
    color: overlay.white,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xs,
    // Review C2: ~1.7x so tall Arabic marks are not clipped (also at 1.3x font scale).
    lineHeight: 20,
    includeFontPadding: false,
    textShadowColor: 'rgba(0,0,0,0.35)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  accentCard: {
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.md,
    ...softShadow,
  },
  accentTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
    includeFontPadding: false,
  },
  versionChip: {
    // v6.10.2 (S-05) — OUT of the mark+name row: its own line under it,
    // centered on the hero's axis (alignSelf, not alignItems on the wrap).
    alignSelf: 'center',
    backgroundColor: overlay.dim,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: overlay.ringSoft,
    maxWidth: '90%',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  versionChipText: {
    color: overlay.white,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    // 8.0.2 — explicit line box + no font padding: the digits can no longer
    // overflow/clip at the bottom of the chip. ~1.7x for tall Arabic marks.
    lineHeight: 20,
    includeFontPadding: false,
    textShadowColor: 'rgba(0,0,0,0.35)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  storageText: {
    color: overlay.white,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    lineHeight: 20,
    includeFontPadding: false,
    textShadowColor: 'rgba(0,0,0,0.35)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  // ── tile grid ──
  sectionTitle: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    paddingHorizontal: spacing.lg,
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
  },
  /** Design phase 4 — one white rounded group; rows = icon square + title + arrow. */
  grid: {
    marginHorizontal: spacing.md,
    // The «about» card below it had no top margin, so the two cards touched.
    marginBottom: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    overflow: 'hidden',
    ...softShadow,
  },
  tile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 60,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  tilePressed: {
    backgroundColor: colors.elevated,
  },
  tileLabel: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
    includeFontPadding: false,
  },
});
