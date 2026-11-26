import * as Font from 'expo-font';

/**
 * The app's single typeface. Every style references the family names in
 * ui/theme.ts (fonts.regular / semiBold / bold); the files live in
 * assets/fonts. There is no font picker and no live font swap, so nothing
 * re-registers a family while the app runs.
 */
export async function loadAppFonts(): Promise<void> {
  await Font.loadAsync({
    AppFont_Regular: require('../../assets/fonts/app-regular.ttf'),
    AppFont_SemiBold: require('../../assets/fonts/app-semibold.ttf'),
    AppFont_Bold: require('../../assets/fonts/app-bold.ttf'),
  });
}
