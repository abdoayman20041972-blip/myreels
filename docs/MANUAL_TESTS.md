# 8.0.0 manual device tests

Everything below is covered by jest where logic is concerned. These checks need a real phone (real Keystore, real PBKDF2 speed, real files). Install over the old version first (same signature, no data loss).

## 0. Before anything
- [ ] Facade (weather) entry key still opens the lock sequence after the update (its row is unchanged, not pepper-bound).
- [ ] Install 8.0.0 over 7.5.1. App opens, library and folders are intact, About shows 8.0.0 (109).
- [ ] Encrypted videos made before 8.0.0 still play (MRLV unchanged).

## 1. Password migration (hidden folder, app lock password, decoy password)
- [ ] With an existing password: open the hidden folder / unlock with the correct password once. It opens at the same speed as before (no endless "checking").
- [ ] Close the app fully, open again, enter the SAME old password: still works (the row was upgraded in the background).
- [ ] Wrong password still fails and counts toward the cooldown.
- [ ] Set a NEW app-lock password (8+ chars), lock, unlock: works. Same for a new hidden-folder password.
- [ ] Verify time on this phone feels under about 1 s. Note the phone model.
- [ ] Weak phone (if available): the first unlock is not slower than 7.5.1.

## 2. Keystore unreadable message
- [ ] Hard to force on a real phone. If it ever appears: the text is "تعذر قراءة مفتاح الأمان من الجهاز، حاول تاني بعد قليل", the failed-attempt counter does not move, and a retry later works.

## 3. Decoy
- [ ] Set a decoy password. Unlock with the real one, the decoy one and a wrong one: all take about the same time.
- [ ] Decoy unlock hides private content; real unlock shows it.
- [ ] Remove the decoy; the lock screen still works.
- [ ] After the app re-counts the real password (new phone speed, rare), open the decoy once; later decoy and real unlocks take about the same time.

## 4. Held files (Settings > Data > الملفات الأصلية المحفوظة)
- [ ] Hide or encrypt a video so an original is held. It appears with a state line.
- [ ] Delete one confirmed original: it asks first, then removes it; the current copy still plays.
- [ ] "No video linked" / only-copy files ask for a stronger confirmation and are never deleted automatically.
- [ ] In the decoy session the screen is not available.
- [ ] 24 h after an original was parked (not after the proof), and once the verification pass has run, a confirmed held original is gone by itself. Unproven ones stay.

## 5. Vault and sweep safety
- [ ] Reboot the phone, open the app: encrypted videos still open (master key not replaced).
- [ ] With a very small library or after clearing the gallery, no private file is parked or removed.
- [ ] Delete a video, then check it does not come back; empty the trash, original is discarded.

## 6. Playback and thumbnails
- [ ] Play a large encrypted video with low free storage: a readable error card appears, no crash, other temps untouched.
- [ ] Scroll the feed with many encrypted videos: playback starts promptly, thumbnails appear (frames are not blank).
- [ ] Share an encrypted video: works, or a clear "no space" message.

- [ ] Large encrypted video (over 150 MiB) with a blank first frame: thumbnail stays the placeholder, no full decrypt.
- [ ] Dark opening scene: thumbnail is not wrongly rejected forever (heuristic; note any case).

## 7. Error log
- [ ] Settings > share the error log: no file paths or media/vault file names inside.

## 8. Release
- [ ] GitHub release v8.0.0 points at the hardening-8 build commit and its SHA-256 matches the downloaded APK.
- [ ] APK installs over 7.5.1 without uninstalling (same signature).
