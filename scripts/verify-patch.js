// Fails the install (and therefore the EAS build) if the expo-media-library
// native patch was not applied. Without it, Android < 13 throws
// "Missing MEDIA_LIBRARY permissions" and the library stays empty.
/* global __dirname */
const fs = require('fs');
const path = require('path');
const file = path.join(
  __dirname, '..', 'node_modules', 'expo-media-library', 'android', 'src', 'main',
  'java', 'expo', 'modules', 'medialibrary', 'MediaLibraryModule.kt',
);
if (!fs.existsSync(file)) {
  console.error('[verify-patch] MediaLibraryModule.kt not found: ' + file);
  process.exit(1);
}
if (!fs.readFileSync(file, 'utf8').includes('MyReels patch')) {
  console.error('[verify-patch] expo-media-library patch is NOT applied. Failing build.');
  process.exit(1);
}
console.log('[verify-patch] OK: expo-media-library patch is applied.');
