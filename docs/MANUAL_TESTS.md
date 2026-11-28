# 8.0.0 / 8.0.1 manual device tests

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

- [ ] Kill the app (swipe away / force stop) right after the first correct unlock of an old password, before and after waiting a few seconds: the old password still works after restart either way (migration never loses the row).
- [ ] Slowest phone you have: a row at the 600k cap still verifies within the 12 s watchdog; if it feels slow, note the time (the app should have lowered the count after a slow verify).

## 2. Keystore unreadable message
- [ ] Keystore invalidation with v3 rows: change the screen lock type or add a fingerprint on a phone with a v3 password, then open the app. Either the password still works, or the Keystore message shows (never "wrong password", no cooldown). Do NOT clear app data first; report what happened.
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

- [ ] Held-file proof with a locked vault (app locked, or vault key unavailable): the file stays held, shows unverifiable, nothing is deleted.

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

- [ ] Swipe quickly through large encrypted videos so prefetches are cancelled mid-way: no crash, no stuck spinner, no leftover temp growth, the next video still plays.

## 7. Error log
- [ ] Settings > share the error log: no file paths or media/vault file names inside.

## 7b. 8.0.1 fixes (device only)
- [ ] Notes sheet: open a video's notes, tap the input. The sheet sits flush on the keyboard, no strip of video between them (try twice, also after closing and reopening the sheet).
- [ ] Mute button (top-left): one tap mutes at once, the second tap unmutes at once, also two fast taps in a row.
- [ ] Lock button: while locked the feed does not scroll, taps, double tap, pinch, long press and edge drags do nothing, and like, notes, speed, share, more and mute do nothing. The hide button still works. Hide everything while locked: the lock button and the restore (eye) button stay; unlock works. The back key does nothing while locked.
- [ ] Lock, then background the app until the app lock shows: after unlocking, the feed is not touch-locked.
- [ ] Lock in the middle of holding for 2x speed or scrubbing: the speed goes back to normal and the video plays on.
- [ ] Launcher icon is the previous icon (black tile, gradient R). If the old new-style icon still shows, reboot the launcher or reinstall.
- [ ] Settings header colours: still pending his reference image.

## 7c. 8.0.2 fixes (device only)

- [ ] Notes (comments) sheet: open it, tap the field. The sheet sits directly on the keyboard, no strip of video between them. Close the keyboard and reopen it several times, also after rotating the phone.
- [ ] Closed notes sheet: its bottom reaches the physical bottom of the screen, no black band under it. The tab bar is hidden while it is open and comes back after it closes.
- [ ] Rename a folder, create a folder (name step) and rename a video: the field rises above the keyboard each time.
- [ ] If you use a floating keyboard: the sheet stays fully visible, not pushed down.
- [ ] Other sheets (speed, sort, add to folder, PIN, pattern, password): unchanged.
- [ ] Settings header: no R mark, "My Reels" in white, the old violet, pink and amber colours; the pill, storage line and version chip are readable and nothing is clipped, also with a larger system font.

## 7d. 8.0.3 diagnostic (device only)

- [ ] Notes sheet: screenshot with the sheet closed-to-open and no keyboard, then one with the keyboard up (the red box must be readable).
- [ ] More sheet (three dots): screenshot with no keyboard, then rename and screenshot with the keyboard up.
- [ ] Settings > Privacy > change password: new password sheet, screenshot with no keyboard, then with the keyboard up.

## 7e. 8.0.4 (device only)

- [ ] Notes sheet, More sheet (rename), password sheets: with the keyboard up the sheet touches the keyboard, no strip of video between them. Also after closing and reopening, and after hiding the keyboard.
- [ ] Settings > folder order: rename, move up and down (three dots), order survives closing the app; the decoy session shows its own folders and order.
- [ ] Settings > Encryption: "encrypted X of Y" matches your phone, the list shows the reasons in Arabic, tapping a row opens that video, hidden videos are not counted.
- [ ] Disguise: Settings, app info and the uninstall dialog show Weather with the weather icon; the launcher shows My Reels with the real icon.

## 7f. 8.1.0 (device only)

- [ ] Weather icon selected: the home-screen name is "Weather" (a launcher may need a moment or a re-select).
- [ ] Settings > Privacy > change password, and the password prompt: the confirm button is fully visible, without the keyboard and with it up. Device-unverified fix.
- [ ] More sheet rename and the folder rename sheets: still sit on the keyboard (8.0.4 behaviour).

## 8. Release
- [ ] GitHub release v8.0.0 still has the 8.0.0 APK (not replaced) and v8.0.1 points at the hardening-8 build commit with a matching SHA-256.
- [ ] APK 8.0.1 (versionCode 110) installs over 8.0.0 without uninstalling (same signature).
