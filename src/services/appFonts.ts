import * as Font from 'expo-font';
import { Asset } from 'expo-asset';
import { requireNativeModule } from 'expo-modules-core';
import { Cairo_400Regular, Cairo_600SemiBold, Cairo_700Bold } from '@expo-google-fonts/cairo';
import { Tajawal_400Regular, Tajawal_500Medium, Tajawal_700Bold } from '@expo-google-fonts/tajawal';
import {
  Almarai_400Regular,
  Almarai_700Bold,
  Almarai_800ExtraBold,
} from '@expo-google-fonts/almarai';
import {
  ReadexPro_400Regular,
  ReadexPro_600SemiBold,
  ReadexPro_700Bold,
} from '@expo-google-fonts/readex-pro';
import { FONT_FAMILY_IDS, type FontFamilyId } from '../domain/fontFamily';

export { FONT_FAMILY_IDS } from '../domain/fontFamily';
export type { FontFamilyId } from '../domain/fontFamily';

/**
 * v6.4 — app-wide FONT FAMILY customization.
 *
 * Every style in the app references the canonical family names
 * (Cairo_400Regular / Cairo_600SemiBold / Cairo_700Bold — see ui/theme.ts),
 * which are baked into static StyleSheets and therefore impossible to swap
 * per-render. The trick that makes a live font switch work WITHOUT touching a
 * single style: the selected family's weight files are REGISTERED UNDER THE
 * CANONICAL NAMES. `fonts.semiBold` keeps pointing at "Cairo_600SemiBold",
 * but that name now resolves to e.g. Tajawal 500 — the whole app re-renders
 * in the new typeface on the next paint.
 *
 * Every family is ALSO registered under its real names so the settings
 * picker can render each option's label in its own font (a live preview).
 *
 * Weight mapping (each family ships different cuts):
 *   cairo    : 400 / 600 / 700            (the canonical itself)
 *   tajawal  : 400 / 500→semiBold / 700
 *   almarai  : 400 / 700→semiBold / 800→bold
 *   readex   : 400 / 600 / 700
 */

/** The canonical names every style in the app references. */
export const CANONICAL_FONT_NAMES = [
  'Cairo_400Regular',
  'Cairo_600SemiBold',
  'Cairo_700Bold',
] as const;

export type CanonicalFontName = (typeof CANONICAL_FONT_NAMES)[number];

/** One family's three weight files mapped onto the canonical slots. */
type FontFiles = Record<CanonicalFontName, number>;

/** The selectable families (ids live in the pure domain module). */
const FAMILY_IDS: readonly FontFamilyId[] = FONT_FAMILY_IDS;

/** The selected family's files, registered under the CANONICAL names. */
const ALIASES: Record<FontFamilyId, FontFiles> = {
  cairo: {
    Cairo_400Regular: Cairo_400Regular,
    Cairo_600SemiBold: Cairo_600SemiBold,
    Cairo_700Bold: Cairo_700Bold,
  },
  tajawal: {
    Cairo_400Regular: Tajawal_400Regular,
    Cairo_600SemiBold: Tajawal_500Medium,
    Cairo_700Bold: Tajawal_700Bold,
  },
  almarai: {
    Cairo_400Regular: Almarai_400Regular,
    Cairo_600SemiBold: Almarai_700Bold,
    Cairo_700Bold: Almarai_800ExtraBold,
  },
  readex: {
    Cairo_400Regular: ReadexPro_400Regular,
    Cairo_600SemiBold: ReadexPro_600SemiBold,
    Cairo_700Bold: ReadexPro_700Bold,
  },
};

/** Real family names, for the picker's in-font preview labels. */
export const REAL_FONT_NAMES: Record<FontFamilyId, FontFiles> = {
  cairo: ALIASES.cairo, // Cairo's real names ARE the canonical names.
  tajawal: {
    Cairo_400Regular: Tajawal_400Regular,
    Cairo_600SemiBold: Tajawal_500Medium,
    Cairo_700Bold: Tajawal_700Bold,
  },
  almarai: {
    Cairo_400Regular: Almarai_400Regular,
    Cairo_600SemiBold: Almarai_700Bold,
    Cairo_700Bold: Almarai_800ExtraBold,
  },
  readex: {
    Cairo_400Regular: ReadexPro_400Regular,
    Cairo_600SemiBold: ReadexPro_600SemiBold,
    Cairo_700Bold: ReadexPro_700Bold,
  },
};

/**
 * Boot-time load: registers the selected family under the canonical names
 * AND every other family under its real names (preview labels). Call once,
 * before the first screen renders (the splash stays up until it resolves).
 */
export async function loadAppFonts(selected: FontFamilyId): Promise<void> {
  const all: Record<string, number> = {};
  for (const id of FAMILY_IDS) {
    const real = REAL_FONT_NAMES[id];
    const prefix = id === 'cairo' ? 'Real_' : `Real_${id}_`;
    for (const [slot, file] of Object.entries(real)) {
      // Cairo's real names collide with the canonical aliases — give the
      // preview copies a distinct prefix so the two roles never fight.
      all[`${prefix}${slot}`] = file;
    }
  }
  Object.assign(all, ALIASES[selected]);
  await Font.loadAsync(all);
}

/** The preview name for a family's semiBold slot (renders picker labels). */
export function previewFontName(id: FontFamilyId): string {
  const prefix = id === 'cairo' ? 'Real_' : `Real_${id}_`;
  return `${prefix}Cairo_600SemiBold`;
}

/**
 * v6.5 — LIVE font switch that ACTUALLY switches on Android.
 *
 * The v6.4 attempt unloadAsync'd the canonical names and re-registered them —
 * but the ANDROID native module (expo-font 58) implements NEITHER unloadAsync
 * NOR a replacing loadAsync through the JS API: `Font.unloadAsync` throws
 * UnavailabilityError, and the fallback `Font.loadAsync` is a SILENT NO-OP for
 * a name the JS cache already marks loaded. The switch therefore never
 * happened, yet the old code reported success — the exact «لا يتم تغيّر الخط
 * عندما تغيّره من الداخل» report.
 *
 * The way in: the native module's OWN loadAsync(name, localUri) calls
 * ReactFontManager.addCustomFont(name, typeface) — which REPLACES the
 * typeface registered under that name. Resolving the ttf asset to a localUri
 * and calling the native module DIRECTLY bypasses the JS-side no-op, swaps
 * the typeface natively, and (after the caller remounts the tree so every
 * Text re-resolves its family) the whole app paints in the new typeface.
 *
 * The unload+load path stays as the fallback for runtimes that DO implement
 * unloadAsync. Returns false only when both paths are refused — the caller
 * then tells the user a restart applies the font (never a silent no-op).
 */

type NativeFontLoader = {
  loadAsync: (fontFamilyName: string, localUri: string) => Promise<void>;
};

/** Lazily-acquired direct handle on the ExpoFontLoader native module. */
let nativeLoader: NativeFontLoader | null | undefined;

function getNativeFontLoader(): NativeFontLoader | null {
  if (nativeLoader === undefined) {
    try {
      nativeLoader = requireNativeModule('ExpoFontLoader') as NativeFontLoader;
    } catch {
      nativeLoader = null;
    }
  }
  return nativeLoader;
}

/** Re-register ONE canonical name natively with `file`'s typeface. */
async function forceReloadAlias(name: CanonicalFontName, file: number): Promise<void> {
  const loader = getNativeFontLoader();
  if (!loader) {
    throw new Error('ExpoFontLoader native module unavailable');
  }
  const asset = Asset.fromModule(file);
  await asset.downloadAsync();
  if (!asset.localUri) {
    throw new Error(`font asset for ${name} resolved no localUri`);
  }
  await loader.loadAsync(name, asset.localUri);
}

export async function switchAppFont(next: FontFamilyId): Promise<boolean> {
  const files = ALIASES[next];
  const entries = Object.entries(files) as [CanonicalFontName, number][];
  try {
    // Primary path (Android): direct native re-registration.
    await Promise.all(entries.map(([name, file]) => forceReloadAlias(name, file)));
    return true;
  } catch {
    // Fallback: the documented unload+load path (runtimes with unloadAsync).
    try {
      await Promise.all(CANONICAL_FONT_NAMES.map((name) => Font.unloadAsync(name)));
      await Font.loadAsync(ALIASES[next]);
      return true;
    } catch {
      try {
        await Font.loadAsync(ALIASES[next]);
      } catch {
        /* both paths refused — report failure honestly */
      }
      return false;
    }
  }
}
