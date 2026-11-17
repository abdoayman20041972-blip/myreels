/**
 * All user-facing strings (Arabic). No hard-coded text in components (plan 6.1).
 */
export const strings = {
  appName: 'My Reels',

  // Tabs
  tabHome: 'الرئيسية',
  tabFolders: 'المجلدات',
  tabSettings: 'الإعدادات',

  // Pseudo folders / scopes
  unsorted: 'غير مصنف',
  liked: 'المعجب بها',
  allVideos: 'كل الفيديوهات',

  // Common actions
  play: 'تشغيل',
  back: 'رجوع',
  cancel: 'إلغاء',
  delete: 'حذف',
  edit: 'تعديل',
  send: 'إرسال',
  close: 'إغلاق',
  ok: 'حسناً',

  // Feed
  endOfFeed: 'خلصت الفيديوهات الجديدة',
  startOver: 'ابدأ من جديد',
  playError: 'تعذر تشغيل هذا الفيديو',
  skip: 'تخطي',
  retry: 'إعادة المحاولة',
  comment: 'تعليق',
  comments: 'التعليقات',
  commentHint: 'اكتب ملاحظتك على هذا الفيديو',
  share: 'مشاركة',
  speed: 'السرعة',
  more: 'المزيد',
  markUnseen: 'تعليم كغير مشاهدة',
  videoInfo: 'معلومات الفيديو',
  infoFilename: 'اسم الملف',
  infoFolder: 'المجلد',
  infoDuration: 'المدة',
  infoResolution: 'الدقة',
  infoDate: 'التاريخ',
  markedUnseenToast: 'تم تعليم الفيديو كغير مشاهدة',
  shareDoneToast: 'تمت المشاركة',
  shareFailedToast: 'تعذرت المشاركة',

  // Empty states
  emptyGeneral: 'لا توجد فيديوهات بعد. اسمح بالوصول للمعرض أو أعد فحص المكتبة.',
  emptyFolder: 'لا توجد فيديوهات في هذا المجلد.',
  // v4.1 — folder grid section divider (app-only group)
  appOnlySectionTitle: 'فيديوهات خاصة بالتطبيق',
  emptyLiked: 'لم تعجب بأي فيديو بعد. اضغط على القلب في الفيد.',
  emptyUnseenGeneral:
    'شاهدت كل الفيديوهات. عطّل «إخفاء المشاهدة» من الإعدادات أو أعد تعيين سجل المشاهدة.',

  // Comments
  deleteCommentTitle: 'حذف التعليق',
  deleteCommentBody: 'هل تريد حذف هذا التعليق؟',
  editComment: 'تعديل التعليق',
  commentTooLong: 'التعليق أطول من 2000 حرف',

  // Folders
  foldersTitle: 'المجلدات',
  videosCount: 'فيديو',
  // v6.5.3 — قواعد العدد والتمييز: counted-noun forms for every live count
  // (folder cards, vault cards, stats, sheets). 1 → «فيديو واحد» · 2 → «فيديوهان»
  // · 3-10 → «3 فيديوهات» · 11+ → «11 فيديو». Consumed via pluralizeCount().
  videosCountForms: { one: 'فيديو واحد', two: 'فيديوهان', few: 'فيديوهات', many: 'فيديو' },
  imagesCountForms: { one: 'صورة واحدة', two: 'صورتان', few: 'صور', many: 'صورة' },
  filesCountForms: { one: 'ملف واحد', two: 'ملفان', few: 'ملفات', many: 'ملف' },
  playsCountForms: { one: 'مرة تشغيل واحدة', two: 'مرتا تشغيل', few: 'مرات تشغيل', many: 'مرة تشغيل' },
  commentsCountForms: { one: 'تعليق واحد', two: 'تعليقان', few: 'تعليقات', many: 'تعليق' },
  unseenCount: 'غير مشاهد',
  // v6.6 — labels the folder card's unseen badge («447 جديد») so it can't
  // be read as a second, conflicting count next to the total below it.
  folderBadgeNew: 'جديد',
  rescan: 'إعادة فحص المعرض',
  rescaning: 'جارٍ فحص المعرض…',
  emptyLibrary: 'لا توجد فيديوهات في المكتبة',
  emptyLibraryHint: 'أضف فيديوهات للهاتف ثم أعد الفحص',
  filterAll: 'الكل',
  filterUnseen: 'غير مشاهد',
  filterLiked: 'المعجب بها',

  // v6.5 — user-created folders (مجلداتي)
  myFoldersSection: 'مجلداتي',
  // v6.6 — the thumb-zone create card's subtitle («مجلد جديد +»).
  myFoldersCreateCardHint: 'فيديوهات تختارها بنفسك',
  a11yCreateFolder: 'إنشاء مجلد جديد',
  createFolderTitle: 'مجلد جديد',
  createFolderPickStep: 'اختر الفيديوهات',
  createFolderPickHint: 'كل فيديوهات التطبيق — ابحث وحدّد ما تريد',
  createFolderNameStep: 'سمِّ المجلد واختر أيقونته',
  createFolderNamePlaceholder: 'اسم المجلد',
  createFolderIconLabel: 'أيقونة المجلد',
  createFolderDone: 'إنشاء المجلد',
  createFolderNext: 'التالي',
  createFolderBack: 'رجوع',
  createFolderNoVideos: 'لم تختر أي فيديوهات بعد',
  createFolderNoName: 'اكتب اسمًا للمجلد أولًا',
  createFolderDoneToast: 'أُنشئ المجلد «%1» بـ %2 فيديو',
  createFolderFailedToast: 'تعذر إنشاء المجلد',
  addToFolder: 'إضافة إلى مجلد',
  addToFolderTitle: 'إضافة إلى مجلد',
  addToFolderEmpty: 'لا توجد مجلدات بعد — أنشئ أول مجلد من زر + في المجلدات',
  addedToFolderToast: 'أُضيف إلى «%1»',
  videosAddedToast: 'تمت إضافة %1 فيديو',
  addVideoToFolderFailedToast: 'تعذرت الإضافة إلى المجلد',
  userFolderEmptyTitle: 'هذا المجلد فارغ',
  userFolderEmptyBody: 'اضغط «إضافة فيديوهات» لاختيار فيديوهات من كل التطبيق',
  userFolderAddVideos: 'إضافة فيديوهات',
  removeFromFolder: 'إزالة من المجلد',
  removeFromFolderToast: 'أُزيل %1 فيديو من المجلد',
  renameFolder: 'إعادة تسمية المجلد',
  folderRenamedToast: 'تم تغيير اسم المجلد',
  changeFolderIcon: 'تغيير أيقونة المجلد',
  deleteFolder: 'حذف المجلد',
  deleteFolderConfirmTitle: 'حذف المجلد',
  deleteFolderConfirmBody:
    'سيُحذف مجلد «%1» من مجلداتك. الفيديوهات نفسها لن تُحذف وستبقى في مكتبتك كما هي. هل تريد المتابعة؟',
  folderDeletedToast: 'تم حذف المجلد',
  userFolderPlaybackLabel: 'مجلدي',

  // Search (Phase 5)
  searchPlaceholder: 'بحث في الفيديوهات',
  searchResults: 'النتائج',
  searchEmpty: 'لا توجد نتائج مطابقة',
  a11yClearSearch: 'مسح البحث',

  // v6.5 — search suggestions + hashtag chips
  searchSection: 'البحث',
  searchGroupHint: 'الاقتراحات والهاشتاقات وسجل عمليات البحث',
  searchSuggestionsSetting: 'اقتراحات أثناء الكتابة',
  searchSuggestionsSettingHint: 'رقائق أسماء تتطابق مع الحروف التي تكتبها تحت خانة البحث',
  searchHashtagsSetting: 'صف الهاشتاقات وآخر عمليات البحث',
  searchHashtagsSettingHint: 'أكثر الأسماء تكرارًا وآخر عمليات البحث تحت خانة البحث',
  clearSearchHistorySetting: 'مسح سجل البحث',
  clearSearchHistoryDoneToast: 'تم مسح سجل عمليات البحث',
  // v6.5.2 — the search settings info row: the old hint repeated the page
  // subtitle verbatim; this one tells the user WHERE the features appear.
  searchSettingsWhereTitle: 'أين تظهر هذه العناصر؟',
  searchSettingsWhereHint:
    'أسفل شريط البحث في شاشة المجلدات — الاقتراحات أثناء الكتابة، وصف الهاشتاقات عند إفراغ الحقل',
  recentSearchesLabel: 'آخر عمليات البحث',
  topNamesLabel: 'الأكثر تكرارًا',
  suggestionsLabel: 'اقتراحات',
  a11ySuggestionChip: 'اقتراح بحث',
  a11yRecentChip: 'بحث سابق',

  // Sort (Phase 5)
  sortNewest: 'الأحدث',
  sortOldest: 'الأقدم',
  sortName: 'الاسم',
  sortDuration: 'الأطول',
  a11ySortButton: 'تغيير ترتيب الفيديوهات',

  // Playback gestures (Phase 6)
  secondsShort: 'ث',
  gesturesSection: 'الإيماءات',
  gestureDoubleTapTitle: 'نقر مزدوج',
  gestureDoubleTapHint: 'إعجاب بالفيديو',
  gestureHoldTitle: 'ضغط مطوّل',
  gestureHoldHint: 'سرعة مضاعفة مؤقتة أثناء الضغط',
  gestureSeekTitle: 'سحب أفقي',
  gestureSeekHint: 'اسحب لليسار للتقديم ولليمين للتأخير',
  gesturePinchTitle: 'قرص بإصبعين',
  gesturePinchHint: 'تكبير حتى 4 أضعاف (\u20664x\u2069) مع السحب للتحريك',

  // Folder detail

  // Settings
  playbackSection: 'التشغيل',
  muteSetting: 'كتم الصوت',
  muteBadgeMuted: 'مكتوم',
  muteBadgeSound: 'الصوت يعمل',
  // v3.1 — the session-mute policy hint. The RLM (U+200F) anchors keep the
  // closing parenthesis attached to the Arabic run on every renderer.
  muteSessionHint:
    'لجلسة التشغيل الحالية فقط: يبدأ التطبيق دائمًا مكتومًا — ارفع أو اخفض الصوت من أزرار الجهاز لتشغيله، ويستمر الصوت معك حتى إغلاق التطبيق نهائيًا (\u200Fوليس مجرد خروجه للخلفية\u200F)',
  hapticsSetting: 'الاهتزاز',
  hapticsSettingHint: 'اهتزاز خفيف عند الإعجاب والمشاركة والاختيار',
  hideWatchedSetting: 'إخفاء المشاهدة',
  hideWatchedSettingHint: 'عرض غير المشاهدة فقط في الفيد الرئيسي',
  // v6.0 — auto-scroll (advance to the next reel on end)
  autoScrollSetting: 'التمرير التلقائي',
  autoScrollSettingHint: 'الانتقال تلقائيًا للفيديو التالي عند انتهاء الحالي بدل تكراره',
  pipSetting: 'الصورة داخل الصورة',
  pipSettingHint: 'يستمر الفيديو في نافذة عائمة عند الخروج من التطبيق (\u200Fأندرويد ٨ وأحدث\u200F)',
  defaultSpeedSetting: 'السرعة الافتراضية',
  defaultSpeedSettingHint: 'تُطبّق على الفيديوهات التي لم تُعدّل سرعتها يدوياً',
  permissionGranted: 'مسموح — الوصول الكامل للفيديوهات',
  permissionLimited: 'مسموح — وصول محدد لجزء من الفيديوهات',
  permissionDenied: 'غير مسموح — اضغط للسماح',
  fixPermission: 'إصلاح الوصول',
  expandAccess: 'توسيع التحديد',
  librarySection: 'المكتبة',
  lastSync: 'آخر فحص',
  never: 'لم يتم بعد',
  statsWatched: 'مشاهدة',
  statsLiked: 'إعجاب',
  // v3.1 — library counts in Settings
  libraryStatsSection: 'إحصائيات المكتبة',
  appOnlyCountLabel: 'خاصة بالتطبيق',
  appOnlyCountHint: 'فيديوهات داخل التطبيق فقط — تبقى في مجلدها ولا تظهر في معرض الهاتف',
  hiddenCountLabel: 'المجلد الخفي',
  hiddenCountHint: 'فيديوهات محفوظة في المجلد الخفي داخل التطبيق',
  resetWatch: 'إعادة تعيين سجل المشاهدة',
  resetWatchConfirmTitle: 'إعادة تعيين سجل المشاهدة',
  resetWatchConfirmBody:
    'ستصبح كل الفيديوهات غير مشاهدة. الإعجابات والتعليقات لن تتأثر. هل تريد المتابعة؟',
  resetDoneToast: 'تم إعادة تعيين سجل المشاهدة',
  aboutSection: 'حول التطبيق',
  versionLabel: 'الإصدار',

  // (v6.0 — the download feature and all its strings were removed.)
  rescanDoneToast: 'تم فحص المكتبة',
  rescanLibraryAction: 'فحص المكتبة الآن',
  syncFailedToast: 'تعذّر فحص المكتبة',
  syncBusyToast: 'الفحص قيد التنفيذ بالفعل',

  // Reels side actions (v2.1)
  actionLike: 'إعجاب',
  actionLiked: 'أعجبني',
  actionComments: 'تعليقات',
  actionShare: 'مشاركة',
  actionFullscreen: 'ملء الشاشة',
  actionCleanMode: 'إخفاء الواجهة',
  actionMore: 'المزيد',

  // Appearance & customization (v2.1)
  settingsAppearance: 'المظهر والتخصيص',
  accentColor: 'لون التمييز',
  showActionLabels: 'عرض أسماء الأزرار',
  showActionLabelsHint: 'أسماء تحت أزرار الإعجاب والمشاركة في الفيد',
  showFolderChip: 'عرض اسم المجلد',
  showFolderChipHint: 'بطاقة اسم المجلد فوق اسم الفيديو',
  showFilename: 'عرض اسم الفيديو',
  showFilenameHint: 'اسم الملف أسفل الفيديو',
  progressThickness: 'سُمك شريط التقدم',
  thin: 'نحيف',
  normal: 'عادي',
  thick: 'سميك',

  // v6.4 — appearance customization: icon shape + font family
  iconStyleSetting: 'شكل الأيقونات',
  iconStyleSettingHint: 'بدّل شكل كل أيقونات التطبيق دفعة واحدة',
  iconStyleDefault: 'افتراضي',
  iconStyleOutline: 'مفرّغ',
  iconStyleFilled: 'ممتلئ',
  iconStyleSharp: 'حاد',
  fontSetting: 'خط التطبيق',
  fontSettingHint: 'عائلة الخط المستخدمة في كل الواجهات',
  fontCairo: 'Cairo — القاهرة',
  fontTajawal: 'Tajawal — تجوال',
  fontAlmarai: 'Almarai — المراعي',
  fontReadex: 'ريدكس برو — Readex Pro',
  fontAppliedToast: 'تم تغيير خط التطبيق',
  fontRestartToast: 'أعد تشغيل التطبيق لتطبيق الخط الجديد',
  iconPreviewRow: 'معاينة',

  // v6.5 — appearance sub-section titles (settings restructure)
  appearanceColorsSection: 'الألوان',
  appearanceIconsSection: 'الأيقونات',
  appearanceFontsSection: 'الخطوط',
  appearanceFeedSection: 'عناصر الواجهة',
  iconSizeScaleSetting: 'حجم الأيقونات',
  iconSizeScaleSettingHint: 'تصغير أو تكبير كل أيقونات التطبيق معًا',
  iconSizeSmall: 'صغير',
  iconSizeLarge: 'كبير',
  iconChipStyleSetting: 'شكل خلفيات الأيقونات',
  iconChipStyleSettingHint: 'هيئة المربعات الملونة خلف الأيقونات في القوائم',
  iconChipRounded: 'حواف دائرية',
  iconChipSquare: 'مربع',
  iconChipCircle: 'دائرة',

  // v2.1 — (v3.1: the mute-on-launch preference was removed; the session
  // mute policy is fixed behavior now — see muteSessionHint)

  // Privacy & security (v2.1)
  privacySecurity: 'الخصوصية والأمان',
  appLock: 'قفل التطبيق بالبصمة',
  appLockHint: 'يُطلب فتح القفل عند تشغيل التطبيق',
  lockTimeout: 'مهلة القفل',
  lockImmediately: 'فورًا',
  lock30: '30 ثانية',
  lock1m: 'دقيقة',
  lock5m: '5 دقائق',
  lockedTitle: 'التطبيق مقفل',
  unlockWithFingerprint: 'فتح بالبصمة',
  lockPrompt: 'افتح My Reels',
  lockConfirmChange: 'أكّد هويتك لتغيير القفل',
  lockNotAvailable: 'فعّل بصمة أو قفل شاشة على الجهاز أولًا',
  hiddenFolder: 'المجلد الخفي',
  showHiddenInFolders: 'إظهار المجلد الخفي في المجلدات',
  openHiddenFolder: 'فتح المجلد الخفي',
  hiddenPassword: 'كلمة سر المجلد',
  setPassword: 'تعيين كلمة سر',
  changePassword: 'تغيير كلمة السر',
  removePassword: 'إزالة كلمة السر',
  enterPassword: 'أدخل كلمة السر',
  confirmPassword: 'أعد إدخال كلمة السر',
  passwordTooShort: 'كلمة السر 4 أحرف على الأقل',
  passwordsDontMatch: 'كلمتا السر غير متطابقتين',
  wrongPassword: 'كلمة السر غير صحيحة',
  forgotPassword: 'نسيت كلمة السر؟',
  // v6.0 — app-lock PIN (works with or without biometrics)
  appLockPinSetting: 'رمز قفل التطبيق',
  appLockPinSettingHint: 'رمز من 4 أرقام لفتح التطبيق — يعمل مع البصمة أو بدلها على الأجهزة بلا بصمة',
  appPinEnter: 'أدخل رمز القفل',
  appPinSet: 'تعيين رمز القفل (4 أرقام)',
  appPinChange: 'تغيير رمز القفل',
  appPinRemove: 'إزالة رمز القفل',
  appPinMustBe4: 'الرمز يجب أن يكون 4 أرقام بالضبط',
  appPinWrong: 'الرمز غير صحيح',
  appPinUnlock: 'فتح',
  appPinDeleteDigit: 'حذف رقم',
  appPinHint: 'يُفتح تلقائيًا عند إدخال الرقم الرابع',
  appPinChecking: 'جارٍ التحقق…',
  appPinCheckingSecs: 'جارٍ التحقق… (%1ث)',
  appPinSlow: 'استغرق التحقق وقتًا أطول من المتوقع — حاول مرة أخرى',
  appPinError: 'تعذّر التحقق، حاول مرة أخرى',
  appPinConfirmNew: 'أعد إدخال الرمز الجديد',
  appPinSetNew: 'أدخل الرمز الجديد (4 أرقام)',
  renameVideo: 'إعادة تسمية',
  renameDoneToast: 'تم تغيير الاسم',
  renameClearedToast: 'أُعيد الاسم الأصلي',
  watchStatsSection: 'إحصائيات المشاهدة',
  watchStatsGroupHint: 'وقت المشاهدة والمجلدات والفيديوهات الأكثر تكرارًا',
  statsTotalWatchTime: 'وقت المشاهدة',
  statsVideosWatched: 'فيديوهات شُوهدت',
  statsSessions: 'مرات التشغيل',
  statsTopFoldersWeekly: 'أكثر المجلدات مشاهدة (آخر ٧ أيام)',
  statsTopVideosWeekly: 'أكثر الفيديوهات مشاهدة (آخر ٧ أيام)',
  statsAllTime: 'الإجمالي الكلي',
  statsEmptyTitle: 'لا توجد بيانات بعد',
  statsEmptyBody: 'شاهد بعض الفيديوهات وستظهر إحصائياتك هنا خلال دقائق',
  confirm: 'تأكيد',
  moveToHidden: 'نقل إلى المجلد الخفي',
  unhide: 'إظهار (إرجاع للمكتبة)',
  movedToHiddenToast: 'تم النقل إلى المجلد الخفي — لم يعد يظهر في معرض الهاتف',
  unhiddenToast: 'تمت إعادة الفيديو إلى المكتبة',
  hiddenEmpty: 'لا توجد فيديوهات في المجلد الخفي',
  hiddenNote: 'الفيديوهات هنا محفوظة داخل التطبيق فقط ولا تظهر في معرض الهاتف أو أي تطبيق آخر',
  hideDeniedToast: 'تم إلغاء النقل — بقي الفيديو في معرض الهاتف',
  hideFailedToast: 'تعذر نقل الفيديو إلى المجلد الخفي',
  unhideFailedToast: 'تعذرت إعادة الفيديو إلى المعرض',
  unhideNoPermissionToast: 'يلزم السماح بالوصول للفيديوهات أولاً',
  vaultMigratedToast: 'تم نقل الفيديوهات المخفية إلى داخل التطبيق — لم تعد تظهر في معرض الهاتف',

  // Super security (v4.2)
  superSecuritySection: 'الحماية الفائقة',
  blockScreenshots: 'منع لقطات الشاشة',
  blockScreenshotsHint:
    'محتوى التطبيق يظهر أسود في لقطات الشاشة وتسجيل الشاشة ومشاركة الشاشة',
  vaultEncryption: 'تشفير ملفات المجلد الخفي',
  // The LRI/PDI pair (U+2066/U+2069) isolates «AES-256» as one LTR run so it
  // never renders reversed («256-AES») inside the RTL line.
  vaultEncryptionAllDone: 'كل ملفات المجلد الخفي مشفّرة (\u2066AES-256\u2069)',
  vaultEncryptionStatus: 'مشفّر %1 من %2 · غير مشفّر %3',
  vaultEncryptionMigrating: 'جارٍ التشفير… %1 / %2',
  vaultEncryptionDoneToast: 'تم تشفير %1 ملفًا بنجاح',
  vaultEncryptionFailedToast: 'تعذر تشفير %1 ملفًا — سيُعاد المحاولة تلقائيًا عند فتح المجلد الخفي',
  vaultEncryptionOversizeNote: 'الملفات الأكبر من 50 ميجابايت تبقى داخل التطبيق بدون تشفير للحفاظ على سرعة الفتح',
  backupProtection: 'النسخ الاحتياطي معطّل',
  // v6.5.3 — rewritten: the old hint ended with «(مفعّل دائمًا)» right under a
  // title that says «معطّل», which read as a contradiction. It now states
  // plainly that cloud backup is OFF for privacy and what that protects.
  backupProtectionHint:
    'النسخ الاحتياطي السحابي معطّل لحماية خصوصيتك — لا يمكن استخراج ملفات التطبيق عبر ADB أو أي أداة نسخ احتياطي',
  pwLockoutShort: 'انتظر %1 ثانية قبل المحاولة مجددًا',

  // Private downloads (v2.4)
  saveToGallery: 'حفظ في المعرض',
  saveToGalleryToast: 'تم حفظ الفيديو في معرض الهاتف',
  saveToGalleryFailedToast: 'تعذر حفظ الفيديو في المعرض',
  saveToGalleryNoPermissionToast: 'يلزم السماح بالوصول للفيديوهات أولاً',

  // App-only videos — «خاص بالتطبيق» (v2.6)
  makeAppOnly: 'خاص بالتطبيق',
  madeAppOnlyToast: 'أصبح الفيديو خاصًا بالتطبيق — سيبقى في مجلده ويعمل في الريلز، ولن يظهر في معرض الهاتف أو أي تطبيق آخر',
  appOnlyFailedToast: 'تعذر جعل الفيديو خاصًا بالتطبيق',
  appOnlyDeniedToast: 'تم إلغاء العملية — لم يتغير شيء',
  appOnlyNote:
    'ستبقى الفيديوهات في مجلدها وتعمل في الريلز كالمعتاد، لكن لن تظهر في معرض الهاتف أو أي تطبيق آخر',
  backToLibrary: 'إرجاع إلى المكتبة',
  backToLibraryToast: 'تمت إعادة الفيديو إلى مكتبة الهاتف',

  // Multi-select (v2.5)
  selectedCountLabel: 'محدد',
  selectAll: 'تحديد الكل',
  clearSelection: 'مسح التحديد',
  exitSelection: 'إنهاء التحديد',
  bulkToAppOnly: 'خاص بالتطبيق',
  bulkToHidden: 'للمخفي',
  bulkRestore: 'للمكتبة',
  bulkUnhide: 'إظهار',
  bulkDelete: 'حذف',
  newFolderFromSelection: 'مجلد جديد',
  bulkAppOnlyTitle: 'جعل الفيديوهات خاصة بالتطبيق',
  bulkMoveHiddenTitle: 'نقل إلى المجلد الخفي',
  bulkRestoreTitle: 'إرجاع إلى المكتبة',
  bulkDeleteTitle: 'حذف الفيديوهات',
  bulkMovedToast: 'تم نقل الفيديوهات',
  bulkMovedPartialToast: 'تم نقل بعض الفيديوهات فقط',
  bulkDeniedToast: 'تم إلغاء العملية — لم يتغير شيء',
  bulkFailedToast: 'تعذرت العملية',
  bulkSystemDialogNote: 'قد تطلب أندرويد تأكيدًا واحدًا لحذف النسخ الأصلية من المعرض.',
  bulkRestoreDoneToast: 'تمت إعادة الفيديوهات إلى المكتبة',
  bulkRestoreFailedToast: 'تعذرت إعادة بعض الفيديوهات',
  bulkNoPermissionToast: 'يلزم السماح بالوصول للفيديوهات أولاً',

  // v3.0 — 20-per-batch selection cap
  selectionLimitLabel: 'الحد %1 فيديو في المرة',
  selectionLimitToast: 'الحد الأقصى ٢٠ فيديو في المرة — أنجز هذه المجموعة ثم حدد التالية',

  // Hidden-folder biometric unlock (v2.2)
  hiddenUnlockPrompt: 'افتح المجلد الخفي',
  hiddenBiometric: 'فتح المجلد الخفي بالبصمة',
  hiddenBiometricHint: 'تُطلب البصمة أولًا عند فتح المجلد، وتظل كلمة السر احتياطًا',

  // My comments history (v2.2)
  myCommentsSection: 'تعليقاتي',
  myCommentsRow: 'كل تعليقاتي',
  myCommentsHint: 'كل تعليقاتك وعلى أي فيديو كانت',
  commentsHistoryTitle: 'تعليقاتي',
  commentsHistoryEmpty: 'لا توجد تعليقات بعد. اكتب ملاحظاتك من زر التعليقات في أي فيديو.',
  videoGoneToast: 'ملف هذا الفيديو لم يعد على الجهاز',
  hiddenLockedToast: 'افتح المجلد الخفي أولًا لتشغيل هذا الفيديو',
  commentDeletedToast: 'تم حذف التعليق',

  // Delete from device (v2.2)
  deleteFromDevice: 'حذف من الجهاز',
  deleteVideoConfirmTitle: 'حذف من الجهاز',
  deleteVideoConfirmBody: 'سيُحذف ملف الفيديو نهائيًا من الجهاز، ويبقى سجله (التعليقات والإعجاب) داخل التطبيق. لا يمكن التراجع.',
  deleteDoneToast: 'تم حذف الفيديو من الجهاز',
  deleteDeniedToast: 'تم إلغاء الحذف',
  deleteFailedToast: 'تعذر حذف الفيديو',
  deleteVideosSection: 'حذف الفيديوهات',
  dailyDeleteSetting: 'حذف المشاهد تلقائيًا يوميًا',
  dailyDeleteHint: 'أول مرة تفتح التطبيق كل يوم تُحذف من معرض الهاتف الفيديوهات المكتملة مشاهدتها، ويبقى سجلها داخل التطبيق',
  dailyDeleteConfirmTitle: 'تشغيل الحذف اليومي',
  dailyDeleteConfirmBody: 'كل يوم، أول ما تفتح التطبيق، ستُحذف من معرض الهاتف كل الفيديوهات المكتملة مشاهدتها. الحذف نهائي ولا يمكن التراجع. هل تريد التفعيل؟',
  dailyDeleteOnToast: 'سيبدأ الحذف اليومي من الفتح القادم',
  lastDailyDelete: 'آخر حذف يومي',
  dailyDeleteDoneToast: 'فيديو مشاهد — الحذف اليومي',

  // Permission screen
  allowVideos: 'السماح بالوصول للفيديوهات',
  permissionExplain: 'التطبيق يقرأ الفيديوهات فقط ولا يغير أو يرسل أي شيء',
  permissionDeniedTitle: 'الوصول مرفوض',
  permissionDeniedBody:
    'لتمكين التطبيق من عرض فيديوهاتك، اسمح بالوصول من إعدادات النظام ثم عد إلى التطبيق.',
  openSettings: 'فتح إعدادات النظام',
  limitedAccessBanner: 'لديك وصول محدد لجزء من الفيديوهات فقط',
  preparing: 'جارٍ التهيئة…',
  errorDetails: 'تفاصيل الخطأ (للمطوّر)',
  sendErrorLog: 'إرسال سجل الأخطاء',
  errorLogEmptyToast: 'لا يوجد سجل أخطاء بعد — لا شيء لمشاركته',

  // v3.0 — settings sub-pages (grouped, tappable sections)
  settingsGroupsSection: 'الأقسام',
  dataSection: 'البيانات والحذف',
  playbackGroupHint: 'الصوت والاهتزاز والسرعة وإخفاء المشاهدة',
  appearanceGroupHint: 'اللون والأيقونات والخط وعناصر الواجهة',
  gesturesGroupHint: 'النقر المزدوج والضغط المطوّل والسحب والقرص',
  privacyGroupHint: 'قفل التطبيق والمجلد الخفي وكلمة السر',
  libraryGroupHint: 'الفحص والإحصائيات وأذونات الوصول',
  dataGroupHint: 'إعادة تعيين سجل المشاهدة والحذف اليومي',
  commentsGroupHint: 'كل تعليقاتك وعلى أي فيديو كانت',
  backToSettings: 'العودة إلى الإعدادات',

  // v3.2 — gallery-leak banner + one-tap fix (exposed originals)
  leakBannerText:
    '‏%1 فيديو «خاص بالتطبيق» أو مخفي ما زالت نسخته الأصلية ظاهرة في معرض الهاتف وتطبيقات أخرى',
  leakFixButton: 'إصلاح الآن',
  leakFixTitle: 'إزالة النسخ المكشوفة',
  leakFixBody:
    'سيُحذف من معرض الهاتف النسخة الأصلية لـ %1 فيديو (النسخة الخاصة داخل التطبيق سليمة ولن تتأثر). سيطلب أندرويد تأكيدًا واحدًا. هل تريد المتابعة؟',
  leakFixedToast: 'تمت إزالة %1 نسخة مكشوفة من المعرض',
  leakFixDeniedToast: 'تم الإلغاء — النسخ الأصلية ما زالت في المعرض',
  leakRecoveredToast: 'اكتمل تنظيف %1 نسخة أصلية متبقية من المعرض',

  // v3.2 — edge gestures (brightness / volume)
  edgeGesturesSetting: 'التحكم بالحافة (إضاءة وصوت)',
  edgeGesturesHint:
    'اسحب عموديًا عند الحافة اليسرى لتغيير الإضاءة، وعند الحافة اليمنى لتغيير الصوت — داخل التطبيق فقط',

  // v3.5 — app-private vaults (الصور/الملفات الخاصة)
  vaultImagesTitle: 'الصور الخاصة',
  vaultFilesTitle: 'الملفات الخاصة',
  vaultSubtitlePrivate: 'داخل التطبيق فقط',
  vaultAddImages: 'إضافة صور',
  vaultAddFiles: 'إضافة ملفات',
  vaultImagesEmptyTitle: 'لا توجد صور هنا بعد',
  vaultImagesEmptyBody:
    'اضغط «إضافة صور» واختر صورًا من المعرض — ستُنقل إلى داخل التطبيق وتُحذف نهائيًا من معرض الهاتف وأي تطبيق آخر. لا تظهر صور هذا المجلد في الريلز أبدًا ولا يُستورد شيء تلقائيًا',
  vaultFilesEmptyTitle: 'لا توجد ملفات هنا بعد',
  vaultFilesEmptyBody:
    'اضغط «إضافة ملفات» واختر ما تريد — تُحفظ الملفات داخل التطبيق فقط. ملفات الوسائط تُحذف من مكانها الأصلي تلقائيًا، وما تعذّر حذفه (مثل بعض ملفات التنزيلات) يُخبَر به بصدق',
  vaultPickImagesTitle: 'اختيار صور',
  vaultPickImagesHint: 'اختر صورًا لنقلها إلى داخل التطبيق (٢٠ في المرة)',
  vaultImportButton: 'نقل إلى التطبيق',
  vaultPhotosDeniedTitle: 'الوصول للصور مرفوض',
  vaultPhotosDeniedBody:
    'لنقل الصور وحذفها من المعرض يلزم السماح بالوصول للصور من إعدادات النظام ثم العودة والمحاولة مجددًا — رفض الصور لا يؤثر على بقية التطبيق',
  vaultNoPhotos: 'لا توجد صور في المعرض',
  vaultImportDoneToast: 'تم نقل %1 صورة إلى داخل التطبيق وحذفها من المعرض',
  vaultImportPartialToast: 'نُقلت %1 وأخفقت %2 — الصور التي أخفقت بقيت في المعرض',
  vaultImportDeniedToast: 'تم إلغاء النقل — بقيت الصور في المعرض كما هي ولم يتغير شيء',
  vaultImportFailedToast: 'تعذّر نقل الصور المختارة',
  vaultFilesImportDoneToast: 'تم حفظ %1 ملف داخل التطبيق وحذف أصله من مكانه',
  vaultFilesOriginalsKeptToast:
    'حُفظت %1 ملف داخل التطبيق — تعذر حذف %2 من الأصل تلقائيًا (احذفه يدويًا إن أردت)',
  vaultFilesImportFailedToast: 'تعذّر نسخ الملفات المختارة',
  vaultDeleteConfirmTitle: 'حذف نهائي',
  vaultDeleteDoneToast: 'تم الحذف نهائيًا',
  vaultDeleteFailedToast: 'تعذّر الحذف',
  vaultExportAction: 'إرجاع إلى المعرض',
  vaultExportDoneToast: 'أُعيد الملف إلى معرض الهاتف',
  vaultExportFailedToast: 'تعذّرت إعادة الملف إلى المعرض',
  vaultOpenAction: 'مشاركة أو فتح',
  vaultBusyImporting: 'جارٍ النقل إلى داخل التطبيق',
  // v5.6 — التنقل داخل عارض الصور الخاصة

  // Accessibility labels
  a11yLikeButton: 'إعجاب بهذا الفيديو',
  a11yUnlikeButton: 'إلغاء الإعجاب بهذا الفيديو',
  a11yCommentsButton: 'عرض التعليقات',
  a11yShareButton: 'مشاركة هذا الفيديو',
  a11yCleanModeButton: 'تشغيل الشاشة الخالية',
  a11yExitCleanModeButton: 'إظهار الواجهة',
  a11yMoreButton: 'خيارات إضافية',
  a11yDeleteButton: 'حذف هذا الفيديو من الجهاز',
  a11yMuteButton: 'كتم الصوت',
  a11yUnmuteButton: 'إلغاء كتم الصوت',
  a11ySpeedChip: 'تغيير سرعة التشغيل',
  a11yFullscreenButton: 'عرض بملء الشاشة',
} as const;
