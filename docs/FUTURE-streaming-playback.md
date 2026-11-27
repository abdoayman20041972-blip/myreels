# Future feature: streaming playback of encrypted videos

Status: NOT in 8.0.0. Needs a native change and a new build.

## Today
An encrypted video (MRLV: 1 MiB AES-GCM chunks, see `src/domain/videoCrypto.ts`)
is played from a full decrypted temp copy in `cache/myreels-play`. The playback
window keeps the current video plus neighbours, limited by size and free space
(`src/domain/playbackBudget.ts`). A video larger than the free space cannot be
played; the error card says how much space is needed.

## Idea
A native ExoPlayer `DataSource` that decrypts chunks on read:
- the file stays encrypted on disk, no plaintext copy, no copy delay, no
  free-space need;
- seek maps a byte offset to a chunk index (the format already allows random
  access: fixed chunk size, nonce = prefix || index, AAD = header || lastFlag);
- the master key stays in the Keystore-backed vault; the data source gets
  decrypt access through a native module, not through JS.

## Why it is not in 8.0.0
expo-video cannot take a custom data source from JS. It needs a native module
(or a patch of expo-video) and a build, and the MRLV format must stay exactly
as it is so existing videos keep opening.
