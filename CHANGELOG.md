# Changelog

## 8.3.1 (versionCode 129)

إصلاح عيبين في شاشة «نقل التخزين المشفّر للخارج»: المساحة كانت بتتقري صفر على تليفون فاضي، ومسار الحذف كان ممكن ينقل بين وحدتي تخزين. لا تغيير في صيغة MRLV، ولا في مفتاح التشفير، ولا في السلة أو أنماط المفاتيح.
- **المساحة بتتقري من المسار الصح.** الدالة الأصلية كانت بتاخد `file:///storage/emulated/0/.sys_data_01` وتفتحه بـ`StatFs` كأنه مسار ملف، فبترمي استثناء والـJS بتشوف NaN: الشاشة تعرض «المساحة المتاحة في الوجهة: —» والرسالة تقول «المتاحة الآن 0 ميجابايت» على تليفون فاضي 47 جيجا. دلوقتي بتقبل URI أو مسار، وبتقيس أول مجلد موجود في حدود مساحة الهاتف، وبترجع NaN بدل ما ترمي.
- **مصدر واحد لمسار الوجهة.** الشاشة والفحص الدوري والكنّاس وفحص المفتاح كانوا بيقروا الإعداد المحفوظ بس، وهو مش بيتكتب غير لما النقل يوصل «تم». فأول تشغيل — وبين «نسخ الكل» و«تم» — الصفوف كانت بتشاور على الخارج والتطبيق فاكر إن مفيش مجلد خارجي. دلوقتي `resolveExternalBase()` هو المصدر، والمسار بيتحفظ أول ما المجلد يتجهّز ويبقى قابل للكتابة.
- **ممنوع `move()` بين وحدتي تخزين.** `moveWithinPrivate` كانت بتقرر بـ`isOnExternalRoot()` اللي بيقرا نفس الإعداد غير المحفوظ، فحذف فيديو بعد «نسخ الكل» كان ممكن يمشي على `move()` بين `/storage/emulated/0` و`/data` — العملية اللي تعليق الدالة نفسها بيقول إنها ممكن تسيب وجهة ناقصة بدون أصل. أي ملف بره مساحة التطبيق بقى نسخ متحقق منه + حذف الأصل.
- **رسالة صريحة لما القياس يفشل.** «تعذّر قياس المساحة المتاحة في الوجهة» بدل «المتاحة الآن 0 ميجابايت».
- كل هذا غير متحقَّق على جهاز حتى تُثبَّت نسخة 8.3.1.

## 8.3.0 (versionCode 128)

الفيديوهات المشفّرة تخرج من مساحة التطبيق إلى مجلد محايد على مساحة الهاتف، وكاش التشغيل أصبح إعدادًا. لا تغيير في صيغة MRLV، ولا في مفتاح التشفير، ولا في السلة أو أنماط المفاتيح.
- **«نقل التخزين المشفّر للخارج»** (الإعدادات ← البيانات والحذف): الفيديوهات المشفّرة تنتقل إلى `.sys_data_01/` على مساحة الهاتف، فلا تُحسب داخل مساحة التطبيق. المجلد بنقطة في أوله، بلا أي إشارة إلى MyReels أو Weather، وبداخله `.nomedia` في كل مجلد فرعي فلا يُفهرس شيء في المعرض. أسماء الملفات هناك غامضة (`m_<id>.mrlv`)، والعناوين الأصلية تبقى في قاعدة البيانات فقط. الصلاحية المطلوبة هي «الوصول لكل الملفات» (MANAGE_EXTERNAL_STORAGE) وتُمنح من إعدادات أندرويد، ويظهر التطبيق هناك باسم «Weather».
- **لا فيديو يُفقد.** كل ملف يُنسخ إلى `.part` ثم يُتحقق منه مرتين (الحجم بالضبط + معادلة الحجم داخل ترويسة MRLV، ثم مقارنة بايت ببايت)، وبعدها فقط يُعاد تسميته وتُحدَّث صفّه في قاعدة البيانات. أي اختلاف يمسح `.part` ويتوقف دون أن يمسّ الأصل أو الصف.
- **الوضع الافتراضي: نسخ الكل أولًا ثم الحذف بعد التأكيد.** النسخة الداخلية تبقى كما هي (وسجل تنظيف يحفظها) حتى تضغط «تأكيد وحذف النسخ الداخلية القديمة» بعد تجربة التشغيل. الوضع الثاني (ملف بملف مع حذف الأصل) لا يُختار تلقائيًا أبدًا. وإن كانت المساحة أقل من المطلوب يتوقف الزر ويقول بالضبط كم ميجابايت ناقصة، بدل أن يتحول من نفسه إلى الوضع الذي يحذف.
- **ما يبقى داخل التطبيق دائمًا:** مجلد الملفات المحفوظة (myreels-hold) وهو نص صريح، والفيديوهات غير المشفّرة، وصور الخزنة غير المشفّرة الأكبر من ٥٠ ميجابايت، وسلة المحذوفات، وقاعدة البيانات والصور المصغّرة المشفّرة. الشاشة تعرض عدد هذه العناصر وحجم السلة.
- **الكاش والخصوصية لا يتبدلان صامتين:** المزامنة الدورية للسلة ومجلد الملفات المحفوظة تتوقفان تمامًا أثناء النقل وبعد «نسخ الكل» حتى لا تعتبر النسخ الداخلية ملفات يتيمة. والفحص الذي يقرر إنشاء مفتاح تشفير جديد يقرأ المجلد الخارجي أيضًا، فلا يمكن أن يُستبدل المفتاح وفيديوهاتك كلها في الخارج.
- **كاش التشغيل أصبح إعدادًا** (الإعدادات ← مساحة التخزين): نطاق فك التشفير 0/0 أو 0/1 (افتراضي) أو 1/1، وفك التشفير قبل كلمة السر متوقف افتراضيًا، ومفتاح «مسح الكاش المؤقت تلقائيًا عند الخروج أو القفل» مفعّل افتراضيًا. تغيير أي منها يسري فورًا بلا إعادة تشغيل. زر «مسح الكاش المؤقت الآن» يفرّغ المؤقتات ويعرض ما تحرر، ولا يمسّ الفيديو الذي يعمل الآن.
- كل هذا غير متحقَّق على جهاز حتى تُثبَّت نسخة 8.3.0.

## 8.2.2 (versionCode 127)

The app-only move told the truth about a delete it never made. No change to the MRLV format, the master key, trash or key-mode code.
- **The original of an app-only video is now deleted through Android's own consent dialog, and a delete that did not happen is never reported as success.** The app used expo-media-library's legacy delete, which deletes with a plain MediaStore call per row. Android refuses that for a row another app created, and it shows no dialog: TikTok writes into the primary Pictures location and TikTok owns those rows, so those originals could never be removed, while the move still finished with «تم نقل الفيديوهات». The delete now goes through the package's new API, which raises the one system consent dialog that lets an app remove media it does not own. It is loaded defensively: a build without it keeps the old behaviour rather than losing every delete, and the post-delete re-query is still the only thing that counts as proof.
- **When an original survives, the app says so.** The move's result now carries the number of originals that could not be removed. The cell keeps the amber shield and the video's More sheet keeps the row that opens the original, and the toast names the number and tells him to delete it from the gallery or from Google Photos. A copy of a video backed up to Google Photos lives in the cloud too: no app on the phone can delete that one, only Google Photos or he can.
- Every one of these is device-unverified until the 8.2.2 APK is installed. What is NOT verified here: which of the two failure shapes he actually hit. If the original is still in the PHONE's gallery, the delete never happened and this fixes it. If it is only in Google Photos, the device copy was deleted and what remains is the cloud copy, which the app cannot touch.
## 8.2.1 (versionCode 126)

Two correctness fixes from his first pass on 125, both from his own report: the player ran a different order from the grid, and the filters lied. No change to the MRLV format, the master key, trash or key-mode code.
- **The player plays the grid's order.** The grid and the feed were built from two different lists. The screen made ONE flat sorted list and handed it to both, but the grid does not draw that list as-is: it draws the gallery rows, then the «خاص بالتطبيق» divider, then the app-only rows, while the player was queued from the flat list. In any folder that mixes both kinds, the order inside the player was not the order he saw, and the video he tapped was not the position he tapped it from. There is one rule now, in one place: filter, then sort, then the app-only section last, and the grid and the queue both read it, so they cannot drift again.
- **A filter that matches nothing no longer plays the whole folder.** Two separate lies. Opening the player from a grid filtered to «غير مشاهد» in a folder where everything is watched used to fall back to the folder's scope queue, so it quietly played the WHOLE folder, seen videos included; that is why it looked wrong in nearly every folder, since most folders have nothing unwatched. A list the app was handed is now the list, empty included, and the player says the filter matched nothing. And the grid itself said «لا توجد فيديوهات في هذا المجلد» when the folder was full and only the filter was empty; it now says «لا توجد فيديوهات مطابقة لهذا الاختيار» and points at «الكل». The filter rule itself was already right (unseen = not seen, liked = liked) and is now pinned by tests, including the empty cases.
- Every one of these is device-unverified until the 8.2.1 APK is installed.
## 8.2.0 (versionCode 125)

Folder control, the vault grid's speed, and the selection cap. No change to the MRLV format, the master key, trash or key-mode code.
- **Device folders are renamed and reordered in Settings** (Settings > ترتيب المجلدات > «مجلدات الجهاز»), exactly as before: the folder cards themselves are plain cards again — a tap opens the folder, nothing else, no ⋮ and no drag. Both are stored as settings keys keyed by album id, because the sync re-derives every display_name on each scan. Display only: a folder's identity stays its album id, so renaming «إنستجرام» still sends new Instagram videos into that same folder. Names and orders he already saved still apply.
- **The «كل الفيديوهات» and «المشفرة» cards are gone.** The mixed feed is the home tab; encrypted videos stay in their folder's «فيديوهات خاصة بالتطبيق» section and in each video's More sheet.
- **«الصور الخاصة» loads faster, for real this time.** The old fix capped the work but threw it away: a cell without a stored thumbnail decrypted the WHOLE photo to draw one square, and that render was never kept, so every visit paid it again. Now that render IS kept as the thumbnail (a photo is slow to look at once, then cheap forever), a background sweep fills the rest of the vault instead of stopping at ten per visit, thumbnails of the next two rows are prefetched before he scrolls there, decrypts run three at a time instead of two, and the decrypted frames stay in memory for the whole session. Prepared but OFF: an optional on-disk cache of the 480 px thumbnails (never a full-size photo) that would make a second visit instant — it is wiped by the force wipe, when a decoy session starts, and at every launch, and it stays off until he says yes.
- **The selection cap is his**: Settings > المكتبة > «حد التحديد في المرة» (5 / 10 / 20 / 40 / 50, default 20). «تحديد الكل» selects exactly that many and no longer raises a limit toast.
- **The «تحديد الكل» pill can no longer be clipped**: bounded single-line label with an explicit line box, and both header subtitles stay on one line.
- Duplicate scan reports files it could not read instead of looking like a clean result; the space analyzer's total is labelled for what it measures.
- **«خاص بالتطبيق» survives a failed gallery delete.** When the system dialog leaves an original in the gallery, the video now STAYS app-only with its in-app copy kept (it may be his only copy), and the surviving original is registered so he deletes it himself (amber shield badge + a row in the video's More sheet). The hidden folder is unchanged: it still rolls the whole gallery part back, because a hidden video whose original survived must not stay hidden here while every other app still sees it.
- **The video sort is back to the nine modes he had.** The per-folder «يدوي (ترتيبك)» mode is gone (sheet row, chevrons and hint included); a folder left on it falls back to «الأحدث». The orders he saved are still in settings, untouched.
- **The rename sheet is laid out properly**: the name field with «تأكيد» directly under it, the icon grid after them. The sheet no longer paints the bottom filler that pushed its last row past the screen edge (the same device symptom the two password sheets had), and — the actual cause — a keyboard-lifted sheet is now CAPPED to the room left above the keyboard instead of only being slid up by it, so it sizes to what it has and scrolls instead of hanging off the top. The keyboard pushes it, nothing is clipped.
- **The «مجلد جديد» keyboard fix from 124 is REVERTED: there was nothing to fix.** He said plainly that the create-folder sheet never had that problem («إنشاء مجلد جديد ما فيهوش أصلًا المشكلة دي»), so 125 undoes the whole change: the name step is exactly what it was in 123 (a Modal sheet with its fixed height) and the tests that pinned the inline layout are gone with it. The keyboard fix stays only where the problem was real, the rename sheet.
- **The exposed original is visible at a glance:** the shield badge on that app-only cell turns amber, and the video's More sheet gets a row naming the original whose action opens it in the gallery app so he deletes it himself. The app's own verified delete (one system dialog, MediaStore-confirmed) is only the fallback when no gallery app will take the asset, and a denial is never retried. No automatic retry anywhere.
- **The first video is decrypted before the password.** While the lock screen is up, the app prepares the one video he is most likely to open («أكمل المشاهدة», else the newest encrypted) so playback starts at once after the password instead of waiting on a progress bar. Decryption is preparation only: nothing plays and no sound starts before he is in, and at most two videos are prepared under the usual size budget. The plaintext is wiped on a force wipe, on the first moment of a decoy session, and after three wrong unlock attempts; after the password it is reused by the feed, and dropped within 90 seconds if no feed claims it.
- **Filters and sort are chosen from ONE sheet.** The three filter chips that sat above the folder grid («الكل» / «غير مشاهد» / «المعجب بها») are gone from the screen. The chip that opens the sort sheet carries them too now: the sheet shows the filters on top and the nine sort modes under them, so both are picked from one place. Only that chip stays above the grid, and its label is the live state, the mode plus the filter whenever it is not «الكل» (e.g. «الأقدم · المعجب بها»). A filter tap applies at once and leaves the sheet open, because the order is usually the next thing he sets; a sort tap applies and closes, as before. The filtering itself is unchanged: the grid, and the feed queue it stages, are the same list as before.
- **The selection header says the cap: «١ محدد من ٢٠».** The count used to read «١ محدد» while the limit sat small underneath it. The cap now rides on the count itself, read from his own setting (Settings > المكتبة, 5 / 10 / 20 / 40 / 50, default 20), never a literal: change the setting and the header says so. The subtitle keeps the folder name and drops its «الحد ٢٠ فيديو في المرة» line, because the same number twice in one header read as a glitch. The same header on his own folders («مجلدي») reads the same way.
- **«تحديد الكل» reads in both themes.** Its label was painted with the fixed black meant for text sitting ON the signature colour, but that pill has no fill at all, only an accent border, so in dark mode it was black on a near-black page: invisible. It now uses the theme's own text colour, white in dark and ink in light. The same black-on-a-neutral-surface bug was sitting in four more places on the screens he uses, and all four are fixed the same way: the selection header of his own folders («مجلدي»), the «خاص بالتطبيق» count on the folder grid's divider, the search suggestion chips on the folders tab, and the «مجلد جديد» row in the add-to-folder sheet.
- Every one of these is device-unverified until the 8.2.0 APK is installed.

## 8.1.0 (versionCode 114)

Two device-feedback fixes on 8.0.4. No change to the MRLV format, the master key, trash or key-mode code.
- The Weather icon's home-screen name is now "Weather" (it was الطقس), the same as Settings and app info.
- Password sheets (change password, password prompt): the confirm button was cut with and without the keyboard on the realme C25Y. These two sheets no longer measure the panel gap or paint the filler under it (the 8.0.2/8.0.3 offset again). Every other sheet keeps the 8.0.4 measurement. The cause is inferred from his screenshots; the fix is device-unverified.

## 8.0.4 (versionCode 113)

Keyboard gap, folders, encryption status, disguise v2. No change to the MRLV format, the master key, trash or key-mode code. The 8.0.3 diagnostic overlay is removed.
- Keyboard (all lifted sheets, Modal ones included): the sheet measures how far its PANEL rests above the screen bottom (stable readings, corrected by the live sticky translate) and lifts by that distance, so no strip of video stays under the keyboard. Device-verified numbers from 8.0.3: panels rest 47.5 to 118 dp above the bottom.
- Folders: Settings > folder order. Rename, move up or down, for the folders he created only. The order is saved as a settings key (no database change), with separate keys for the decoy and the real session. Failed saves show a message.
- Encryption: the encryption screen shows "encrypted X of Y" and the list of app-only videos that are not encrypted, with the reason (over the limit, unknown size, waiting). Tapping a row opens that video. Display only: it never encrypts, decrypts or writes. Hidden and missing videos are in no number.
- Disguise v2: the app is called Weather with a weather icon in Settings, app info and the uninstall dialog. "My Reels" and the real icon stay on the launcher entry. The error log share title is neutral.

## 8.0.3 (versionCode 112) DIAGNOSTIC

Diagnostic build, no new fix. A temporary red overlay inside the notes sheet, the More sheet and the password sheets shows screen/window height, bottom inset, the container and panel boxes (measureInWindow), the gap used, the keyboard height (RN and keyboard-controller, with progress) and the real gap between the panel and the keyboard. Used to find why a gap remains under sheets on the realme C25Y (Android 11). The overlay is removed in the next release. No change to the MRLV format, the master key, trash or key-mode code.

## 8.0.2 (versionCode 111)

Keyboard gap and settings header. No change to the MRLV format, the master key, trash or key-mode code.
- Keyboard (all sheets, one shared mechanism in Sheet): the notes sheet container ends above the screen bottom (the tab bar slot) while the keyboard lift was measured from the screen bottom, so about 125 dp was lifted twice. The sheet now measures the band under its container (dp, window coordinates), adds it to the keyboard offset (closed stays 0) and paints the band in the panel colour, so the sheet reaches the screen bottom. The value is held while the keyboard is up, a wild reading never replaces it, split-screen uses the window height, Modal sheets are not measured. The 40 dp settle step from 8.0.1 is removed.
- The rename sheets (folder rename / new folder, the video rename field) now rise above the keyboard like the comments and password sheets.
- A floating or zero-height keyboard (keyboard-controller 1.22.7 lacks library PR #1731) no longer pushes a sheet under the navigation bar.
- Settings header: no R mark, the title "My Reels" is text only; the old violet, pink and amber gradient is back with white text; the "خزنتك محمية" pill and the storage line sit on dark glass for contrast; more space under the title; chip text can no longer clip (taller line boxes, one line, shrink to fit).

## 8.0.1 (versionCode 110)

Fixes from device feedback on 8.0.0. No change to the MRLV format, the master key, trash or key-mode code.
- Notes sheet: a measured settle correction closes any strip of video between the sheet and the keyboard (bounded to 40 dp, never lowers the sheet, undoes itself under a constant measurement bias).
- Mute button: flips the player first and reads the live store value, so mute and unmute are immediate, also on a fast second tap. Wider hit area.
- Touch lock: it no longer hides the controls and no longer uses a full-screen layer. While locked the pager, every gesture and every button are off, except the hide button and the lock button. The app lock coming up ends the touch lock. Locking in the middle of a hold, seek or edge drag cleans that gesture up.
- App icon: back to the previous icon (black tile, pink to orange R). In-app header colours are unchanged (waiting for a reference).

## 8.0.0 (versionCode 109)

Hardening release. The MRLV encryption FORMAT is unchanged and files made by older versions stay readable. The master key, trash and key-mode code are not changed. videoCrypto.ts did change (head-only decrypt for thumbnails) without touching the format.

### Safety of stored files
- The app never creates a replacement master key while encrypted data may exist; it fails loudly with a retry instead.
- The held-originals sweep verifies a parked original before deleting it and keeps it on any doubt. A row-less or unverifiable file is never deleted.
- The orphan sweep parks nothing on an empty library, when most files look orphaned, or when a listing fails. It has a per-run cap.
- A private copy is accepted only with a positive integrity signal.
- The Keystore pepper is never regenerated while any pin2$ (PIN, pattern, decoy) or v3$ (hidden-folder, app-lock, decoy password) row exists. The facade entry key is a plain salted SHA-256 row (fk1$), not pepper-bound, so it is not part of that guard.
- Deleted videos stay deleted: parked originals are discarded after the delete commits and on trash purge.
- Held originals are discarded 24 h after they were parked (heldAt, was 7 days), and only once the deferred verification pass has proven the current copy. Unproven, unverifiable or row-less ones are never deleted.

### Held files screen (Settings > Data)
- Review every held original with its state (replaced, no video, in trash, only copy, in use, unverifiable).
- Delete one only after a fresh-state check and proof. "Delete confirmed only" removes just the verified ones. The decoy session cannot open it.

### Passwords (hidden folder, app lock, decoy)
- The PBKDF2 round count is measured on the phone (floor 20k, cap 600k, 800 ms budget, best of 5 probe runs). A noisy probe alone cannot weaken a stored row: a row is lowered only when its real verify also exceeded the budget.
- New password rows (v3) are bound to a Keystore pepper (HMAC over the PBKDF2 output): a copied database cannot be guessed offline.
- Old rows (legacy SHA-256, v2) keep working. After a correct entry they are rewritten in the background: write, read back, verify, and only then used. A failed write restores the old row (one retry); the new row is kept only if it proves the same password.
- If the Keystore cannot be read, the lock screen and the sheets say "تعذر قراءة مفتاح الأمان من الجهاز، حاول تاني بعد قليل". It is never counted as a wrong attempt.
- For password-type decoys, the decoy row and the dummy check aim to match the real row's cost, so unlock time should not reveal a decoy. After the real row is re-counted, the decoy row follows at the decoy's next unlock, so there can be a short lag.
- There is no reset-vault button, by decision.

### Playback and thumbnails
- Size-aware playback window (per-video cap, total cap, free-space reserve).
- Readable error cards for no space and key unavailable. A failed temp decrypt no longer wipes other temps.
- Thumbnail backfill decrypts only the head of the video; a full decrypt is the fallback only for videos up to 150 MiB. Most blank or partial frames are rejected (a heuristic, not a guarantee).
- Error log scrubs device paths and media/vault file names.

### Known limits
- Native streaming playback is not part of 8.0.0 (docs/FUTURE-streaming-playback.md).
- A thumbnail frame in the cache may stay until the cache is cleared if the app is killed mid-job.
- A decoy password row is re-counted at the decoy's next unlock after the real row changes.
- If a rollback write fails and the new row is not proven, the retry state is kept in memory only (it is logged as CRITICAL).
