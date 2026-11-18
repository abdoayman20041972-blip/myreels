/**
 * v6.8.2 — CUSTOM ENTRY (Expo SDK 58): pin the app's layout direction to RTL.
 *
 * Why: My Reels is Arabic-only (strings.ar.ts, every screen right-to-left),
 * and every directional glyph is drawn for RTL (the back button is
 * chevron-forward ›, rows deepen with chevron-back ‹, «التالي» is
 * arrow-back ←). Up to now the direction followed the DEVICE locale via
 * React Native's I18nManager defaults — on a phone set to English (or any
 * LTR language) the whole layout silently mirrored to LTR while the arrows
 * kept their RTL assumption, producing backwards navigation.
 *
 * The Expo-SDK-58-appropriate fix: a custom entry that calls
 * I18nManager.allowRTL(true) + I18nManager.forceRTL(true) BEFORE requiring
 * expo-router/entry. On Android these write the persisted RTL preference
 * the native side reads at startup, so the app renders RTL regardless of
 * the device language from the next launch onward (on an Arabic-locale
 * phone it was already RTL on the first launch — the device locale is RTL).
 * The calls are `require`-ordered (not `import`ed) so Metro cannot hoist
 * expo-router's entry above them.
 *
 * forceRTL needs one restart to take effect on a non-Arabic phone's very
 * first session — that single transitional launch is the documented RN
 * behavior; there is no app.json switch for RTL in Expo.
 */
const { I18nManager } = require('react-native');

I18nManager.allowRTL(true);
I18nManager.forceRTL(true);

require('expo-router/entry');
