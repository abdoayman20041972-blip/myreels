/**
 * All user-facing strings (Arabic). No hard-coded text in components (plan 6.1).
 */
export const strings = {
  appName: 'My Reels',
  encryptedBadge: 'مشفّر',
  encryptionTitle: 'التشفير',
  encryptionLimitTitle: 'حد التشفير التلقائي',
  encryptionLimitNote: 'الفيديوهات الأكبر من الحد معزولة داخل التطبيق لكنها غير مشفرة.',
  encryptionOpenNote: 'الفيديو المشفر يتأخر فتحه عدة ثوانٍ، ويزيد الوقت مع الحجم.',
  encryptionAutoTitle: 'التشفير التلقائي عند فتح التطبيق',
  encryptionAutoOff: 'متوقف (الافتراضي). التشفير يتم فقط عند الضغط على «شفّر الآن».',
  encryptionAutoOn: 'مفعّل: يُشفَّر تلقائيًا بعد فتح التطبيق.',
  hiddenEncryptToggleTitle: 'تشفير الفيديوهات عند إخفائها',
  // 8.2.0 — the default is OFF (he asked for the merge not to change how the
  // app behaves today), so the ON line can no longer call itself the default.
  hiddenEncryptOn: 'مفعّل: أي فيديو تخفيه من الآن يُشفَّر فور إخفائه.',
  hiddenEncryptOff: 'متوقف (الافتراضي): الإخفاء ينقل الفيديو إلى الخزنة دون تشفير.',
  encryptionHiddenNote:
    'الفيديوهات التي تخفيها من الآن تُشفَّر تلقائيًا. ما أخفيته قبل ذلك يبقى كما هو دون تغيير. فقدان مفتاح التشفير (حذف التطبيق أو مسح بياناته) يعني فقدان الفيديوهات المشفّرة نهائيًا.',
  hiddenEncryptedToast: 'شُفّر %1 فيديو أُخفي حديثًا',
  hiddenEncryptSkippedToast: '%1 فيديو أكبر من حد التشفير — أُخفي لكنه غير مشفّر',
  hiddenEncryptFailedToast: 'تعذّر تشفير %1 فيديو أُخفي — بقي مخفيًا لكنه غير مشفّر',
  encryptionRunNow: 'شفّر الآن',
  encryptionStatusLine: 'مشفّر %1 من %2',
  encryptionStatusNone: 'لا توجد فيديوهات خاصة بالتطبيق',
  encryptionStatusAll: 'كل الفيديوهات الخاصة مشفّرة',
  encryptionStatusListTitle: 'غير مشفّرة (%1)',
  encryptionStatusMore: '+%1 أخرى',
  encryptionReasonOverLimit: 'أكبر من الحد',
  encryptionReasonUnknownSize: 'الحجم غير معروف',
  encryptionReasonPending: 'في الانتظار',
  encryptionVideoGone: 'الفيديو لم يعد متاحًا',
  encryptionDoneToast: 'تم تشفير %1 فيديو',
  encryptionNothingToast: 'لا توجد فيديوهات خاصة بالتطبيق لتشفيرها',
  encryptionAllDoneToast: 'كل الفيديوهات الخاصة (%1) مشفّرة بالفعل',
  encryptionAllLargeToast: '%1 فيديو أكبر من الحد المحدد، لم يُشفَّر',
  encryptionFailedToast: 'تعذّر تشفير %1 فيديو، حاول لاحقًا',
  encryptionNoSpaceToast: 'المساحة غير كافية للتشفير',
  manualEncrypt: 'تشفير هذا الفيديو',
  manualDecrypt: 'إلغاء التشفير',
  manualEncryptTitle: 'تشفير هذا الفيديو؟',
  manualDecryptTitle: 'إلغاء تشفير هذا الفيديو؟',
  manualConfirmBody:
    'حجم الفيديو: %1. المساحة المؤقتة المطلوبة: %2.\nسيتأخر فتحه عدة ثوانٍ في كل مرة.',
  manualDecryptBody: 'حجم الفيديو: %1. المساحة المؤقتة المطلوبة: %2.',
  manualProgress: 'جارٍ التنفيذ…',
  manualCancel: 'إلغاء العملية',
  manualCancelledToast: 'أُلغيت العملية والفيديو سليم',
  manualDoneToast: 'تم',
  manualFailedToast: 'تعذّرت العملية والفيديو سليم',
  appIconSection: 'أيقونة التطبيق واسمه',
  facadeNotesTitle: 'ملاحظاتي',
  facadeNotesEmpty: 'لا توجد ملاحظات بعد',
  facadeNotesNew: 'ملاحظة جديدة',
  facadeNotesSave: 'حفظ',
  facadeNotesClose: 'إغلاق',
  facadeNotesDelete: 'حذف',
  facadeNotesSearch: 'بحث في الملاحظات',
  facadeNotesPinned: 'المثبتة',
  facadeNotesOthers: 'الأخرى',
  facadeNotesUndo: 'تراجع',
  facadeNotesDeleted: 'تم حذف الملاحظة',
  facadeNotesNoResults: 'لا توجد نتائج',
  facadeNotesPin: 'تثبيت',
  facadeNotesTitleHint: 'العنوان',
  facadeNotesBodyHint: 'اكتب ملاحظتك',
  facadeWeatherSearch: 'ابحث عن مدينة',
  facadeWeatherFeels: 'الإحساس',
  facadeWeatherHumidity: 'الرطوبة',
  facadeWeatherWind: 'الرياح كم/س',
  facadeWeatherUpdated: 'آخر تحديث',
  facadeWeatherHourly: 'ساعة بساعة',
  facadeWeatherDaily: 'الأسبوع',
  facadeWeatherToday: 'اليوم',
  facadeWeatherNow: 'الآن',
  facadeWeatherHigh: 'العظمى',
  facadeWeatherLow: 'الصغرى',
  facadeWeatherNoResults: 'لا توجد نتائج',
  facadeWeatherOffline: 'لا يوجد اتصال',
  appIconNote:
    'الأيقونة والاسم على الشاشة الرئيسية هما المكان الوحيد الذي يعمل فيه التمويه. عند تفعيل «واجهة التمويه» يفتح التطبيق على تطبيق وهمي يعمل فعلًا (آلة حاسبة أو ملاحظات أو طقس) ولا يظهر التطبيق الحقيقي إلا بعد إدخال مفتاح الدخول ثم سرّك. في إعدادات الجوال يظهر دائمًا باسم «Weather»، وقد يتأخر تغيير الأيقونة لحظات. لا يمس بياناتك أو إعداداتك.',
  facadeToggle: 'واجهة التمويه',
  facadeToggleHint: 'تحتاج قفلًا مفعّلًا. تعود الواجهة فور الخروج من التطبيق.',
  facadeHowTitle: 'كيف تدخل التطبيق الحقيقي',
  facadeHowOwnKey: 'مفتاحك',
  facadeHowKey: (key: string) =>
    `كل دخول يبدأ بمفتاح الدخول: اكتب ${key} أولًا. المفتاح يتغيّر من «مفتاح الدخول» في الإعدادات، وكل محاولة تستهلكه، فاكتبه من جديد في كل مرة.`,
  facadeHowCalculator: (key: string) =>
    `الآلة الحاسبة: اكتب ${key} ثم اضغط = (خطوة المفتاح). بعدها اكتب سرّك: رمز PIN ثم =، أو ضغطة مطوّلة على = لكلمة السر أو النمط.`,
  facadeHowNotes: (key: string) =>
    `الملاحظات: ملاحظة جديدة عنوانها ${key} وبدون نص ثم حفظ (خطوة المفتاح). بعدها ملاحظة جديدة عنوانها سرّك وبدون نص ثم حفظ.`,
  facadeHowWeather: (key: string) =>
    `الطقس: اكتب ${key} في خانة البحث عن مدينة وأرسل (خطوة المفتاح). بعدها اكتب سرّك في نفس الخانة وأرسل.`,
  facadeNeedsLock: 'فعّل قفل التطبيق أولًا',
  appIconUnsupported: 'هذه الميزة تحتاج النسخة الجديدة من التطبيق.',
  appIconDefault: 'الأصلي (My Reels)',
  appIconCalculator: 'آلة حاسبة',
  appIconNotes: 'مفكرة ملاحظات',
  appIconWeather: 'تطبيق طقس',
  appIconCurrent: 'الحالي',
  appIconChangedToast: 'تم تغيير الأيقونة، قد يتأخر ظهورها لحظات',
  appIconFailedToast: 'تعذّر تغيير الأيقونة',
  decoySection: 'الرمز الوهمي',
  decoyNote:
    'سر ثانٍ (من نفس نوع القفل: رمز أو كلمة سر أو نمط) يفتح التطبيق نفسه مع إخفاء كل ما هو خاص بالتطبيق (الفيديوهات الخاصة والمجلد الخفي والصور الخاصة)، والمحتوى العام يعمل عادي. والبصمة تفتح الوضع الوهمي عندما يكون موجودًا (الحقيقي بالسر الحقيقي فقط). هذه الصفحة لا تظهر إلا بالجلسة الحقيقية.',
  decoyAdd: 'إضافة رمز وهمي',
  decoyChange: 'تغيير الرمز الوهمي',
  decoyRemove: 'إزالة الرمز الوهمي',
  decoyRemoveTitle: 'إزالة الرمز الوهمي؟',
  decoyRemoveBody: 'لن يفتح هذا الرمز التطبيق بعد الآن. لا يتأثر أي فيديو أو بيانات.',
  decoySaved: 'تم حفظ الرمز الوهمي',
  decoyRemoved: 'تمت إزالة الرمز الوهمي',
  realSameAsDecoy: 'لا يمكن أن يكون الرمز الحقيقي مثل الرمز الوهمي',
  decoySameAsReal: 'لا يمكن أن يكون الرمز الوهمي مثل الرمز الحقيقي',
  decryptingVideo: 'جارٍ فك التشفير…',
  decryptFailed: 'تعذّر فتح الفيديو المشفر',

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

  // Held originals (8.0.0): the user's own review and clean
  heldFilesRow: 'الملفات الأصلية المحفوظة',
  heldFilesHint: 'راجعها قبل ما تمسح أي حاجة',
  heldFilesTitle: 'الملفات الأصلية المحفوظة',
  heldFilesIntro:
    'لما فيديو بيتشفّر أو بيتفك تشفيره، الملف الأصلي بيتحفظ هنا كأمان. مفيش حاجة بتتمسح من غير ما تختار، وأي مسح بيتأكد الأول إن النسخة الحالية مطابقة.',
  heldFilesEmpty: 'مفيش ملفات أصلية محفوظة',
  heldFilesTotal: (count: number, size: string) => `${count} ملف · ${size}`,
  heldStateReplaced: 'هيتمسح بعد التأكد إن النسخة الحالية مطابقة',
  heldStateNoVideo: 'مفيش فيديو في المكتبة مرتبط بيه. ممكن يكون النسخة الوحيدة',
  heldStateInTrash: 'الفيديو في سلة المحذوفات، وبيتمسح مع تفريغها',
  heldStateOnlyCopy: 'النسخة الحالية مفقودة. ده الأصل الوحيد وهيترجع لوحده',
  heldStateInUse: 'مستخدم دلوقتي',
  heldStateUnverifiable: 'مش قادر أقارنه بالنسخة الحالية، فهيفضل محفوظ',
  heldDelete: 'مسح',
  heldDeleteAllSafe: (count: number) => `مسح المؤكَّد بس (${count})`,
  heldDeleteTitle: 'مسح الملف الأصلي؟',
  heldDeleteBody: (size: string) =>
    `هيتأكد الأول إن النسخة الحالية مطابقة، وبعدين يمسح الأصل (${size}). المسح نهائي.`,
  heldDeleteNoVideoTitle: 'مسح ملف ممكن يكون النسخة الوحيدة؟',
  heldDeleteNoVideoBody: (size: string) =>
    `مفيش فيديو في المكتبة بيستخدم الملف ده (${size}). لو مسحته مش هتقدر ترجّعه أبدًا. متأكد؟`,
  heldDeleteAllTitle: 'مسح كل الأصول المؤكَّدة؟',
  heldDeleteAllBody: (count: number, size: string) =>
    `${count} ملف (${size}). كل واحد بيتأكد منه لوحده قبل المسح، واللي مش مطابق بيفضل محفوظ. المسح نهائي.`,
  heldChecking: 'بيتأكد…',
  heldDeletedToast: (deleted: number, kept: number) =>
    kept > 0
      ? `اتمسح ${deleted}، وفضل ${kept} محفوظ لأني مقدرتش أتأكد منه`
      : `اتمسح ${deleted}`,
  heldKeptToast: 'فضل محفوظ: مقدرتش أتأكد إن النسخة الحالية مطابقة',
  heldBusyToast: 'فيه مراجعة شغالة في الخلفية. جرّب بعد شوية',

  // Feed
  endOfFeed: 'خلصت الفيديوهات الجديدة',
  startOver: 'ابدأ من جديد',
  playError: 'تعذر تشغيل هذا الفيديو',
  skip: 'تخطي',
  retry: 'إعادة المحاولة',
  playNoSpace: (needMb: number) =>
    `المساحة الفاضية مش كفاية لتشغيل الفيديو ده (محتاج حوالي ${needMb} ميجا فاضية). فضّي مساحة وجرّب تاني`,
  playKeyUnavailable: 'مش قادر أقرأ مفتاح التشفير دلوقتي. الفيديو سليم، جرّب تاني بعد شوية',
  lostEncryptedVideo: 'ملف هذا الفيديو المشفّر مفقود ولا يمكن استرجاعه',
  removeLostVideo: 'إزالة من المكتبة',
  comment: 'ملاحظة',
  comments: 'الملاحظات',
  commentPlaceholder: 'اكتب ملاحظة…',
  commentHint: 'اكتب ملاحظتك على هذا الفيديو',
  noteAtTime: 'عند %1',
  noteGeneral: 'ملاحظة عامة بلا وقت',
  noteTapToTime: 'اضغط للربط بالوقت الحالي',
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
  shareFailedToast: 'تعذرت المشاركة',
  shareNoSpaceToast: 'المساحة الفاضية مش كفاية لمشاركة الفيديو ده. فضّي مساحة وجرّب تاني',

  // Empty states
  emptyGeneral: 'لا توجد فيديوهات بعد. اسمح بالوصول للمعرض أو أعد فحص المكتبة.',
  emptyFolder: 'لا توجد فيديوهات في هذا المجلد.',
  // 8.2.1 — an empty FILTER is not an empty folder (the folder screen).
  emptyFilterGrid:
    'لا توجد فيديوهات مطابقة لهذا الاختيار. اختر «الكل» من زر الترتيب لعرض كل فيديوهات المجلد.',
  // 8.2.1 — the same, inside the player, when the staged list was filtered.
  emptyFilterFeed: 'لا توجد فيديوهات مطابقة لهذا الاختيار.',
  // v4.1 — folder grid section divider (app-only group)
  appOnlySectionTitle: 'فيديوهات خاصة بالتطبيق',
  encryptedFolder: 'المشفرة',
  emptyEncrypted: 'لا توجد فيديوهات مشفرة بعد.',
  emptyLiked: 'لم تعجب بأي فيديو بعد. اضغط على القلب في الفيد.',
  emptyUnseenGeneral:
    'شاهدت كل الفيديوهات. عطّل «إخفاء المشاهدة» من الإعدادات أو أعد تعيين سجل المشاهدة.',

  // Comments
  deleteCommentTitle: 'حذف الملاحظة',
  deleteCommentBody: 'هل تريد حذف هذه الملاحظة؟',
  editComment: 'تعديل الملاحظة',
  commentTooLong: 'الملاحظة أطول من 2000 حرف',

  // Folders
  foldersTitle: 'مكتبتي',
  hiddenEncryptedCaption: 'محمي بكلمة سر',
  welcomeKicker: 'مرحبًا بك',
  continueWatching: 'أكمل المشاهدة',
  videosCount: 'فيديو',
  // v6.5.3 — قواعد العدد والتمييز: counted-noun forms for every live count
  // (folder cards, vault cards, stats, sheets). 1 → «فيديو واحد» · 2 → «فيديوهان»
  // · 3-10 → «3 فيديوهات» · 11+ → «11 فيديو». Consumed via pluralizeCount().
  videosCountForms: { one: 'فيديو واحد', two: 'فيديوهان', few: 'فيديوهات', many: 'فيديو' },
  imagesCountForms: { one: 'صورة واحدة', two: 'صورتان', few: 'صور', many: 'صورة' },
  playsCountForms: {
    one: 'مرة تشغيل واحدة',
    two: 'مرتا تشغيل',
    few: 'مرات تشغيل',
    many: 'مرة تشغيل',
  },
  commentsCountForms: { one: 'ملاحظة واحدة', two: 'ملاحظتان', few: 'ملاحظات', many: 'ملاحظة' },
  unseenCount: 'غير مشاهد',
  rescan: 'إعادة فحص المعرض',
  rescaning: 'جارٍ فحص المعرض…',
  emptyLibrary: 'لا توجد فيديوهات في المكتبة',
  emptyLibraryHint: 'أضف فيديوهات للهاتف ثم أعد الفحص',
  filterAll: 'الكل',
  filterUnseen: 'غير مشاهد',
  filterLiked: 'المعجب بها',

  // v6.5 — user-created folders (مجلداتي)
  myFoldersSection: 'مجلداتي',
  a11yCreateFolder: 'إنشاء مجلد جديد',
  createFolderTitle: 'مجلد جديد',
  createFolderPickStep: 'اختر الفيديوهات',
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
  deviceFoldersSection: 'مجلدات الجهاز',
  folderOrderTitle: 'ترتيب المجلدات',
  folderOrderEmpty: 'لا توجد مجلدات بعد',
  deviceFoldersEmptySection: 'مجلدات مالهاش فيديوهات',
  deviceFoldersEmptyNote:
    'ألبومات موجودة على الجهاز بس مفيهاش فيديوهات ظاهرة دلوقتي. مابتظهرش في الشبكة الرئيسية، وسايبينها هنا عشان تقدر تسمّيها أو ترتّبها.',
  folderOrderNote: 'اضغط على النقاط الثلاث لتغيير الاسم أو نقل المجلد لأعلى أو لأسفل.',
  folderMenuLabel: 'خيارات المجلد',
  folderMenuRename: 'تغيير الاسم',
  folderMoveUp: 'نقل لأعلى',
  folderMoveDown: 'نقل لأسفل',
  folderNameTaken: 'يوجد مجلد بنفس هذا الاسم',
  folderRenamedToast: 'تم تغيير اسم المجلد',
  folderSaveFailed: 'تعذّر الحفظ، حاول مرة أخرى',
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
  searchSuggestionsSetting: 'اقتراحات أثناء الكتابة',
  searchHashtagsSetting: 'صف الهاشتاقات وآخر عمليات البحث',
  clearSearchHistorySetting: 'مسح سجل البحث',
  clearSearchHistoryDoneToast: 'تم مسح سجل عمليات البحث',
  recentSearchesLabel: 'آخر عمليات البحث',
  topNamesLabel: 'الأكثر تكرارًا',
  suggestionsLabel: 'اقتراحات',
  a11ySuggestionChip: 'اقتراح بحث',
  a11yRecentChip: 'بحث سابق',

  // Sort (Phase 5)
  sortNewest: 'الأحدث',
  sortOldest: 'الأقدم',
  sortName: 'الاسم',
  sortDuration: 'الأطول مدة',
  sortShortest: 'الأقصر مدة',
  sortLargest: 'الأكبر حجمًا',
  sortSmallest: 'الأصغر حجمًا',
  sortMostPlayed: 'الأكثر تشغيلًا',
  sortRandom: 'عشوائي',
  a11yTouchLock: 'قفل اللمس',
  a11yTouchUnlock: 'اضغط لفتح القفل',
  touchLockedHint: 'الشاشة مقفلة، اضغط على القفل للفتح',
  sortSheetTitle: 'ترتيب الفيديوهات',
  // 8.2.0 — the sheet that opens from the sort chip now holds the three
  // filters too, under these two section labels.
  sortSheetFilterSection: 'التصفية',
  sortSheetSortSection: 'الترتيب',
  a11ySortAndFilterButton: 'تصفية وترتيب الفيديوهات',
  // 8.2.0 — the lock screen says a video is being prepared, so the warm-up is
  // visible instead of silent. NOT "the first video": the feed's order is
  // random per open, so this is preparation, not a promise.
  preparingFirstVideo: 'جارٍ تجهيز فيديو…',
  sortSaveFailedToast: 'تعذر حفظ ترتيب المجلد — حاول مرة أخرى',
  a11ySortButton: 'تغيير ترتيب الفيديوهات',

  // Playback gestures (Phase 6)
  secondsShort: 'ث',
  gesturesSection: 'الإيماءات',
  gestureDoubleTapTitle: 'نقر مزدوج',
  gestureHoldTitle: 'ضغط مطوّل',
  gestureSeekTitle: 'سحب أفقي',
  gesturePinchTitle: 'قرص بإصبعين',
  // v6.10.2 (S-08) — the gesture CHEATSHEET: what each gesture DOES in the
  // player, as a live-value badge beside its name (the rows were bare
  // two-word titles since the v6.8.1 hint purge — they read as broken
  // settings with missing controls).
  gesturesGuideSection: 'دليل الإيماءات',
  gestureDoubleTapDesc: 'إعجاب بالفيديو',
  gestureHoldDesc: 'تسريع 2x مؤقتًا',
  gestureSeekDesc: 'تقديم وترجيع',
  gesturePinchDesc: 'تكبير وملء الشاشة',

  // Settings
  playbackSection: 'التشغيل',
  muteSetting: 'كتم الصوت',
  startMutedSetting: 'يبدأ التطبيق صامتًا',
  muteBadgeMuted: 'مكتوم',
  muteBadgeSound: 'الصوت يعمل',
  hapticsSetting: 'الاهتزاز',
  hideWatchedSetting: 'إخفاء المشاهدة',
  // v6.0 — auto-scroll (advance to the next reel on end)
  autoScrollSetting: 'التمرير التلقائي',
  pipSetting: 'الصورة داخل الصورة',
  defaultSpeedSetting: 'السرعة الافتراضية',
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
  appOnlyCountLabel: 'خاصة بالتطبيق',
  resetWatch: 'إعادة تعيين سجل المشاهدة',
  resetWatchConfirmTitle: 'إعادة تعيين سجل المشاهدة',
  resetWatchConfirmBody:
    'ستصبح كل الفيديوهات غير مشاهدة. الإعجابات والتعليقات لن تتأثر. هل تريد المتابعة؟',
  resetDoneToast: 'تم إعادة تعيين سجل المشاهدة',
  versionLabel: 'الإصدار',

  // v6.10.2 (S-01) — the real «حول التطبيق» page (/settings/about)
  aboutAppRow: 'عن التطبيق',
  aboutPageTitle: 'عن التطبيق',
  aboutDescription:
    'تطبيق لمشاهدة الفيديوهات المحفوظة على جهازك بطريقة الريلز: تتنقل بينها بالسحب، وتنظّمها في مجلدات، وتحمي ما تريد بقفل أو مجلد مخفي.',
  buildLabel: 'رقم البناء',
  aboutDeveloperSection: 'المطوّر',
  aboutDeveloperName: 'Abdo Nawar',
  aboutDeveloperRole: 'التصميم والتطوير',
  aboutOfflineTitle: 'يعمل دون إنترنت',
  aboutOfflineHint: 'لا يستخدم التطبيق الإنترنت ولا يرسل أي بيانات خارج جهازك',
  aboutLocalTitle: 'بياناتك على جهازك فقط',
  aboutLocalHint: 'الفيديوهات والتعليقات والإعدادات تبقى في هاتفك، ولا تُرفع إلى أي مكان',
  aboutFooter: '© 2026 Abdo Nawar. تطبيق شخصي.',

  // (v6.0 — the download feature and all its strings were removed.)
  rescanDoneToast: 'تم فحص المكتبة',
  rescanLibraryAction: 'فحص المكتبة الآن',
  syncFailedToast: 'تعذّر فحص المكتبة',
  syncBusyToast: 'الفحص قيد التنفيذ بالفعل',

  // Reels side actions (v2.1)
  actionLike: 'إعجاب',
  actionLiked: 'أعجبني',
  actionComments: 'ملاحظات',
  actionShare: 'مشاركة',
  actionFullscreen: 'ملء الشاشة',
  actionCleanMode: 'إخفاء الواجهة',
  actionMore: 'المزيد',

  // Appearance & customization (v2.1)
  settingsAppearance: 'المظهر والتخصيص',
  accentColor: 'لون التمييز',
  storageUsedLabel: 'المساحة المستخدمة',
  vaultProtectedTitle: 'خزنتك محمية',
  // Full-review fix 5 — no export exists and allowBackup is false: say it plainly.
  vaultLossWarning:
    'تنبيه مهم: حذف التطبيق أو مسح بياناته أو الانتقال لهاتف جديد يعني فقدان الخزنة وكل ما فيها نهائيًا — لا توجد نسخة احتياطية',
  showActionLabels: 'عرض أسماء الأزرار',
  showFolderChip: 'عرض اسم المجلد',
  showFilename: 'عرض اسم الفيديو',
  progressThickness: 'سُمك شريط التقدم',
  thin: 'نحيف',
  normal: 'عادي',
  thick: 'سميك',

  // v6.4 — appearance customization: icon shape + font family
  iconStyleSetting: 'شكل الأيقونات',
  iconStyleDefault: 'افتراضي',
  iconStyleOutline: 'مفرّغ',
  iconStyleFilled: 'ممتلئ',
  iconStyleSharp: 'حاد',
  iconPreviewRow: 'معاينة',

  // v6.5 — appearance sub-section titles (settings restructure)
  themeSection: 'السمة',
  themeLight: 'فاتح',
  themeDark: 'داكن',
  themeSystem: 'حسب النظام',
  themeRestartNote: 'تُطبَّق السمة الجديدة بعد إغلاق التطبيق وفتحه من جديد.',
  themeCloseNow: 'إغلاق التطبيق الآن',
  appearanceColorsSection: 'الألوان',
  appearanceIconsSection: 'الأيقونات',
  appearanceFeedSection: 'عناصر الواجهة',
  iconSizeScaleSetting: 'حجم الأيقونات',
  iconSizeSmall: 'صغير',
  iconSizeLarge: 'كبير',
  iconChipStyleSetting: 'شكل خلفيات الأيقونات',
  iconChipRounded: 'حواف دائرية',
  iconChipSquare: 'مربع',
  iconChipCircle: 'دائرة',

  // Privacy & security (v2.1)
  privacySecurity: 'الخصوصية والأمان',
  appLock: 'قفل التطبيق',
  lockTimeout: 'مهلة القفل',
  lockImmediately: 'فورًا',
  lock30: '30 ثانية',
  lock1m: 'دقيقة',
  lock5m: '5 دقائق',
  lockedTitle: 'التطبيق مقفل',
  unlockWithFingerprint: 'فتح بالبصمة',
  lockPrompt: 'افتح التطبيق',
  lockConfirmChange: 'أكّد هويتك لتغيير القفل',
  lockNotAvailable: 'فعّل بصمة أو قفل شاشة على الجهاز أولًا',
  // L-03 — shown when the user picks another method while a lock is on:
  // the first sheet asks for the CURRENT secret (by design), which used to
  // read like «the wrong screen opened».
  decoyMethodUnavailable: 'تعذّر تغيير طريقة القفل الآن',
  lockSwitchVerifyHint: 'للتبديل، أكّد سر طريقة القفل الحالية أولًا',
  hiddenFolder: 'المجلد الخفي',
  showHiddenInFolders: 'إظهار المجلد الخفي في المجلدات',
  openHiddenFolder: 'فتح المجلد الخفي',
  hiddenPassword: 'كلمة سر المجلد',
  // 8.1.2 — the set/change/remove flows used to toast the bare «تأكيد».
  hiddenPwSetToast: 'تم تعيين كلمة سر المجلد',
  hiddenPwChangedToast: 'تم تغيير كلمة سر المجلد',
  hiddenPwRemovedToast: 'تم إزالة كلمة سر المجلد',
  setPassword: 'تعيين كلمة سر',
  changePassword: 'تغيير كلمة السر',
  removePassword: 'إزالة كلمة السر',
  enterPassword: 'أدخل كلمة السر',
  confirmPassword: 'أعد إدخال كلمة السر',
  // H-13 (تقرير المرحلة 6) — الحد الأدنى لطول كلمات السر الجديدة أصبح 6؛
  // كلمات السر القديمة الأقصر تظل تعمل كما هي.
  passwordTooShort: 'كلمة السر 6 أحرف على الأقل',
  // H-13 — تنبيه اختياري (لا يمنع) عند اختيار كلمة سر من أرقام فقط.
  passwordNumericWeakHint: 'كلمة سر من أرقام فقط سهلة التخمين — يُفضّل مزج أحرف وأرقام',
  passwordsDontMatch: 'كلمتا السر غير متطابقتين',
  wrongPassword: 'كلمة السر غير صحيحة',
  forgotPassword: 'نسيت كلمة السر؟',
  // L-07 — shown when a hidden-folder password is set while the biometric
  // unlock is OFF: the settings toggle is the recovery path if it is lost.
  hiddenPwForgotHint:
    'إن نسيتها لاحقًا يمكنك تفعيل «فتح المجلد الخفي بالبصمة» من الإعدادات لفتحه بالبصمة',
  // v6.0 — app-lock PIN (works with or without biometrics)
  appPinEnter: 'أدخل رمز القفل',
  appPinChange: 'تغيير رمز القفل',
  appPinMustBe4: 'الرمز يجب أن يكون 4 أرقام بالضبط',
  appPinWrong: 'الرمز غير صحيح',
  appPinUnlock: 'فتح',
  appPinDeleteDigit: 'حذف رقم',
  appPinHint: 'يُفتح تلقائيًا عند إدخال الرقم الرابع',
  appPinChecking: 'جارٍ التحقق…',
  appPinCheckingSecs: 'جارٍ التحقق… (%1ث)',
  appPinSlow: 'استغرق التحقق وقتًا أطول من المتوقع — حاول مرة أخرى',
  appPinError: 'تعذّر التحقق، حاول مرة أخرى',
  keystoreUnreadable: 'تعذر قراءة مفتاح الأمان من الجهاز، حاول تاني بعد قليل',
  appPinConfirmNew: 'أعد إدخال الرمز الجديد',
  appPinSetNew: 'أدخل الرمز الجديد (4 أرقام)',
  // v6.9 — the app lock's METHOD MODEL (pin / password / pattern / biometric
  // + an optional biometric companion)
  lockMethodSetting: 'طريقة القفل',
  lockMethodPin: 'رمز',
  lockMethodPassword: 'كلمة سر',
  lockMethodPattern: 'نقش',
  lockMethodBiometric: 'بصمة',
  lockAddBiometric: 'إضافة البصمة',
  // A-27 — enable-time honesty: a forgotten secret with no biometric companion is unrecoverable (allowBackup=false).
  lockNoRecoveryWarning:
    'تنبيه مهم: لو نسيت طريقة القفل ولم تكن البصمة مفعّلة، لا توجد أي طريقة لاستعادة الدخول — سيتطلب الأمر حذف التطبيق وكل بياناته معه.',
  lockChangeSecret: 'تغيير السر',
  lockDisable: 'إيقاف القفل',
  lockEnabledToast: 'تم تفعيل قفل التطبيق',
  lockDisabledToast: 'تم إيقاف قفل التطبيق',
  lockMethodChangedToast: 'تم تغيير طريقة القفل',
  lockSecretChangedToast: 'تم تغيير السر',
  lockBiometricVerifyPrompt: 'أكّد بصمتك لتفعيلها مع القفل',
  lockBiometricAddedToast: 'أُضيفت البصمة إلى القفل',
  lockBiometricNotAddedToast: 'تعذّر تأكيد البصمة — فعّلنا القفل بالطريقة الأساسية',
  lockBiometricRemovedToast: 'أُزيلت البصمة من القفل',
  lockOfferBiometric: 'إضافة البصمة أيضًا؟',
  lockOfferBiometricYes: 'نعم، أضفها',
  lockOfferBiometricNo: 'لا، بدون بصمة',
  lockForgetWarning: 'إن نسيت هذا السر فلن يكون هناك استرجاع — سيتعيّن إعادة تثبيت التطبيق',
  lockForgotSecret: 'نسيت السر؟',
  lockForgotBiometricHint: 'افتح بالبصمة ثم أعد تعيين السر من الإعدادات',
  lockPasswordEnter: 'أدخل كلمة السر',
  lockPasswordSetNew: 'أدخل كلمة السر الجديدة (8 أحرف على الأقل)',
  // L-02 — the app-lock password floor is 8 chars; the hidden-folder
  // password keeps its own 4-char floor (strings.passwordTooShort).
  lockPasswordTooShort: 'كلمة السر 8 أحرف على الأقل',
  // The facade arm text is reserved: «123» typed inside a notes/weather
  // facade is step 1 of the hidden lock-screen sequence, never an unlock.
  privacyGateChecking: 'جاري التحقق من البصمة...',
  privacyGatePrompt: 'ضع بصمتك لفتح القفل والخصوصية',
  privacyGateFailed: 'لم يتم التحقق من البصمة',
  privacyGateRetry: 'حاول مرة أخرى',
  privacyGateBlockedTitle: 'سجّل بصمتك أولاً',
  privacyGateBlockedBody: 'القفل والخصوصية بيتفتح بالبصمة بس. سجّل بصمة في إعدادات الموبايل ثم ارجع.',
  facadeKeyRowLabel: 'مفتاح الدخول',
  facadeKeyRowDefault: 'الافتراضي',
  facadeKeyRowCustom: 'مخصص',
  facadeKeyTitle: 'مفتاح الدخول',
  facadeKeyPlaceholder: 'من 3 إلى 8 أرقام',
  facadeKeySave: 'حفظ',
  facadeKeyReset: 'استعادة الافتراضي',
  facadeKeyPrompt: 'ضع بصمتك لتغيير مفتاح الدخول',
  facadeKeyBioFailed: 'لم يتم التحقق من البصمة، لم يتغير شيء',
  facadeKeyErrFormat: 'أرقام فقط',
  facadeKeyErrLength: 'المفتاح من 3 إلى 8 أرقام',
  facadeKeyErrPin: 'مفتاح من 4 أرقام يشبه الرقم السري، اختر عدداً آخر',
  facadeKeyErrSecret: 'المفتاح لا يجوز أن يساوي كلمة السر',
  facadeKeyErrSave: 'تعذر الحفظ، حاول مرة أخرى',
  facadeKeySavedToast: 'تم تغيير مفتاح الدخول',
  facadeKeyResetToast: 'رجع مفتاح الدخول للافتراضي',
  // 8.1.2 — the message hardcoded 123 (the DEFAULT entry key only, and the
  // key is changeable). It now names the entry key itself, not a literal.
  lockPasswordReservedFacade:
    'كلمة السر دي هي مفتاح الدخول للواجهة الوهمية، فمينفعش تتستخدم ككلمة سر — هتتلخبط مع الدخول. غيّر مفتاح الدخول من «مفتاح الدخول» أو اختار كلمة سر غيرها',
  lockPasswordConfirmNew: 'أعد إدخال كلمة السر الجديدة',
  lockPasswordWrong: 'كلمة السر غير صحيحة',
  lockPasswordUnlock: 'فتح',
  lockPatternEnter: 'ارسم النقش لفتح التطبيق',
  lockPatternSetNew: 'ارسم النقش الجديد (4 نقاط على الأقل)',
  lockPatternConfirmNew: 'أعد رسم النقش نفسه',
  lockPatternWrong: 'النقش غير صحيح',
  lockPatternTooShort: 'اربط 4 نقاط على الأقل',
  lockPatternTryAgain: 'ارسم النقش من جديد',
  renameVideo: 'إعادة تسمية',
  renameDoneToast: 'تم تغيير الاسم',
  renameClearedToast: 'أُعيد الاسم الأصلي',
  watchStatsSection: 'إحصائيات المشاهدة',
  statsTotalWatchTime: 'وقت المشاهدة',
  statsVideosWatched: 'فيديوهات شُوهدت',
  statsSessions: 'مرات التشغيل',
  statsTopFoldersWeekly: 'أكثر المجلدات مشاهدة (آخر ٧ أيام)',
  statsTopVideosWeekly: 'أكثر الفيديوهات مشاهدة (آخر ٧ أيام)',
  statsAllTime: 'الإجمالي الكلي',
  // v6.10.2 (S-06) — the refresh key beside the stats caption (replaced
  // the pull-to-refresh that lived inside a nested ScrollView).
  statsRefresh: 'تحديث الإحصائيات',
  // v6.10.2 (S-07) — all-time data with an EMPTY last-7-days window used to
  // blank both weekly lists with no explanation (the empty state keyed to
  // allTime === 0 only). This says it plainly.
  statsWeeklyEmptyTitle: 'لا مشاهدات في آخر ٧ أيام',
  statsWeeklyEmptyBody:
    'إحصائياتك الكلية محفوظة أعلاه — شاهد فيديوهات خلال الأيام القادمة لتظهر القائمتان هنا',
  statsEmptyTitle: 'لا توجد بيانات بعد',
  statsEmptyBody: 'شاهد بعض الفيديوهات وستظهر إحصائياتك هنا خلال دقائق',
  confirm: 'تأكيد',
  moveToHidden: 'نقل إلى المجلد الخفي',
  unhide: 'إظهار (إرجاع للمكتبة)',
  movedToHiddenToast: 'تم النقل إلى المجلد الخفي — لم يعد يظهر في معرض الهاتف',
  unhiddenToast: 'تمت إعادة الفيديو إلى المكتبة',
  hiddenEmpty: 'لا توجد فيديوهات في المجلد الخفي',
  hideDeniedToast: 'تم إلغاء النقل — بقي الفيديو في معرض الهاتف',
  hideFailedToast: 'تعذر نقل الفيديو إلى المجلد الخفي',
  unhideFailedToast: 'تعذرت إعادة الفيديو إلى المعرض',
  unhideNoPermissionToast: 'يلزم السماح بالوصول للفيديوهات أولاً',
  vaultMigratedToast: 'تم نقل الفيديوهات المخفية إلى داخل التطبيق — لم تعد تظهر في معرض الهاتف',

  // Super security (v4.2)
  superSecuritySection: 'الحماية الفائقة',
  blockScreenshots: 'منع لقطات الشاشة',
  // H-03 (تقرير المرحلة 6) — the row's scope is now stated HONESTLY: the
  // AES-256 at-rest encryption covers the private PHOTOS vault;
  // hidden-folder videos live in the app sandbox
  // (invisible to every other app, backups blocked) but are NOT encrypted
  // — the old text claimed «كل ملفات المجلد الخفي مشفّرة» which was false.
  vaultEncryption: 'تشفير الصور الخاصة',
  // The LRI/PDI pair (U+2066/U+2069) isolates «AES-256» as one LTR run so it
  // never renders reversed («256-AES») inside the RTL line.
  vaultEncryptionAllDone:
    'الصور الخاصة مشفّرة (\u2066AES-256\u2069) · الفيديوهات محمية بعزل مجلد التطبيق',
  vaultEncryptionStatus: 'مشفّر %1 من %2 · غير مشفّر %3',
  vaultEncryptionMigrating: 'جارٍ التشفير… %1 / %2',
  vaultEncryptionDoneToast: 'تم تشفير %1 ملفًا بنجاح',
  vaultEncryptionFailedToast: 'تعذر تشفير %1 ملفًا — سيُعاد المحاولة تلقائيًا عند فتح المجلد الخفي',
  backupProtection: 'النسخ الاحتياطي معطّل',
  // v6.10.2 (S-10) — the row's WHY: «معطّل» read as a broken toggle; this
  // states that cloud backup being OFF is a privacy FEATURE.
  backupProtectionHint:
    'تعطيل النسخ الاحتياطي السحابي ميزة أمان — يمنع صعود فيديوهاتك وبياناتك لأي خدمة سحابية',
  pwLockoutShort: 'انتظر %1 ثانية قبل المحاولة مجددًا',

  // Private downloads (v2.4)
  saveToGallery: 'حفظ في المعرض',
  saveToGalleryToast: 'تم حفظ الفيديو في معرض الهاتف',
  saveToGalleryFailedToast: 'تعذر حفظ الفيديو في المعرض',
  saveToGalleryNoPermissionToast: 'يلزم السماح بالوصول للفيديوهات أولاً',

  // App-only videos — «خاص بالتطبيق» (v2.6)
  makeAppOnly: 'خاص بالتطبيق',
  madeAppOnlyToast:
    'أصبح الفيديو خاصًا بالتطبيق — سيبقى في مجلده ويعمل في الريلز، ولن يظهر في معرض الهاتف أو أي تطبيق آخر',
  appOnlyFailedToast: 'تعذر جعل الفيديو خاصًا بالتطبيق',
  appOnlyDeniedToast: 'تم إلغاء العملية — لم يتغير شيء',
  backToLibrary: 'إرجاع إلى المكتبة',
  backToLibraryToast: 'تمت إعادة الفيديو إلى مكتبة الهاتف',

  // Multi-select (v2.5)
  selectedCountLabel: 'محدد',
  // 8.2.0 — the selection header shows the cap with the count («١ محدد من ٢٠»).
  selectionCountOfCap: '%1 محدد من %2',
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
  // 8.2.2 — the originals that could NOT be removed from the gallery. The
  // app cannot delete media another app owns; it must say so, not celebrate.
  bulkMovedSurvivorsToast:
    'نُقلت الفيديوهات، لكن %1 من النسخ الأصلية ما زالت في المعرض. التطبيق لا يستطيع حذفها بنفسه، والخلية معلَّمة بالدرع الكهرماني: احذفها من المعرض أو من Google Photos.',
  bulkDeniedToast: 'تم إلغاء العملية — لم يتغير شيء',
  bulkFailedToast: 'تعذرت العملية',
  bulkSystemDialogNote: 'قد تطلب أندرويد تأكيدًا واحدًا لحذف النسخ الأصلية من المعرض.',
  bulkRestoreDoneToast: 'تمت إعادة الفيديوهات إلى المكتبة',
  bulkRestoreFailedToast: 'تعذرت إعادة بعض الفيديوهات',
  bulkNoPermissionToast: 'يلزم السماح بالوصول للفيديوهات أولاً',

  // v3.0 — 20-per-batch selection cap
  selectionLimitLabel: 'الحد %1 فيديو في المرة',
  selectionCapLabel: 'حد التحديد في المرة',
  selectionCapHint: 'عدد الفيديوهات التي يحددها زر «تحديد الكل» في كل مرة',
  selectionLimitToast: 'الحد الأقصى %1 فيديو في المرة — أنجز هذه المجموعة ثم حدد التالية',

  // Hidden-folder biometric unlock (v2.2)
  hiddenUnlockPrompt: 'افتح المجلد الخفي',
  hiddenBiometric: 'فتح المجلد الخفي بالبصمة',

  // My comments history (v2.2)
  myCommentsSection: 'ملاحظاتي',
  myCommentsRow: 'كل ملاحظاتي',
  commentsHistoryTitle: 'ملاحظاتي',
  commentsHistoryEmpty: 'لا توجد ملاحظات بعد. اكتب ملاحظاتك من زر الملاحظات في أي فيديو.',
  videoGoneToast: 'ملف هذا الفيديو لم يعد على الجهاز',
  hiddenLockedToast: 'افتح المجلد الخفي أولًا لتشغيل هذا الفيديو',
  commentDeletedToast: 'تم حذف الملاحظة',

  // Delete from device (v2.2)
  deleteFromDevice: 'حذف من الجهاز',
  deleteFromDeviceTitle: 'حذف من الجهاز',
  dupTitle: 'كاشف التكرار',
  dupNote:
    'يقارن الحجم والمدة والدقة وبصمة جزء صغير من الملف (البداية والوسط والنهاية). الحذف يمر عبر سلة المحذوفات.',
  dupStart: 'ابدأ الفحص',
  dupRescan: 'فحص من جديد',
  dupStop: 'إيقاف',
  dupScanning: 'جارٍ الفحص',
  dupStopped: 'تم إيقاف الفحص. النتائج جزئية.',
  dupNone: 'لا توجد فيديوهات مكررة',
  // 8.2.0 — files the scan could not read: they were never compared.
  dupUnreadable: 'تعذّرت قراءة %1 ملف، فلم تُقارن — قد توجد تكرارات لم تظهر',
  // L14 — counted-noun forms for the group header: 2 → «نسختان», 3-10 →
  // «3 نسخ», 11+ → «11 نسخة». Consumed via pluralizeCount() (the header used to
  // print «2 نسخ»).
  dupCopiesForms: { one: 'نسخة واحدة', two: 'نسختان', few: 'نسخ', many: 'نسخة' },
  dupKeep: 'يبقى',
  dupWillDelete: 'سيُحذف',
  dupDeleteExtras: 'حذف النسخ الزائدة',
  dupDeleteAll: 'حذف كل النسخ الزائدة',
  dupDeleteTitle: 'حذف النسخ الزائدة؟',
  // L14 — %1 is pluralizeCount(n, videosCountForms): «فيديو واحد», «فيديوهان»,
  // «3 فيديوهات», «11 فيديو» (the old «سيُنقل 5 فيديو» broke the counted-noun rule).
  dupDeleteBody: 'هيتم نقل %1 إلى سلة المحذوفات.',
  trashTitle: 'سلة المحذوفات',
  trashNote:
    'الفيديوهات المحذوفة تبقى هنا 7 أيام ثم تُمسح نهائيًا. تستهلك مساحة داخل التطبيق خلال هذه المدة.',
  trashEmptyState: 'السلة فارغة',
  trashDaysLeft: 'متبقي %1 يوم',
  trashRestore: 'استرجاع',
  trashDeleteForever: 'حذف نهائي',
  trashDeleteForeverTitle: 'حذف نهائي؟',
  trashDeleteForeverBody: 'لن يمكن استرجاع هذا الفيديو بعد ذلك.',
  trashEmpty: 'إفراغ السلة',
  trashEmptyTitle: 'إفراغ السلة؟',
  trashEmptyBody: 'ستُحذف كل الفيديوهات نهائيًا ولا يمكن استرجاعها.',
  trashRestoredToast: 'تم الاسترجاع',
  trashFailedToast: 'تعذر الاسترجاع',
  spaceAnalyzerTitle: 'محلل المساحة',
  // 8.2.0 — the old label promised the app's whole footprint; the number is
  // the library's visible videos only (no vault, no trash, no parked files).
  spaceTotal: 'إجمالي مساحة فيديوهات المكتبة',
  spaceOthers: 'مجلدات أخرى',
  spaceTop10: 'أكبر 10 فيديوهات',
  spaceMeasuring: 'جارٍ قياس الأحجام',
  deleteVideoConfirmTitle: 'حذف الفيديو؟',
  deleteVideoConfirmBody:
    'سينتقل الفيديو إلى سلة المهملات ويبقى فيها ٧ أيام، ويمكنك استرجاعه منها في أي وقت خلالها. بعد ٧ أيام يُحذف نهائيًا. يبقى سجله (التعليقات والإعجاب) داخل التطبيق.',
  deleteDoneToast: 'تم نقل الفيديو إلى سلة المهملات',
  deleteDeniedToast: 'تم إلغاء الحذف',
  deleteFailedToast: 'تعذر حذف الفيديو',
  deletePartialToast: 'نُقل %1 من %2 إلى سلة المهملات، والباقي لم يُحذف وما زال في مكانه',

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
  errorUnexpectedTitle: 'حصل خطأ غير متوقع',
  errorUnexpectedBody:
    'اقفل التطبيق وافتحه تاني. لو الخطأ اتكرر، ابعت سجل الأخطاء من هنا عشان نعرف سببه.',
  errorDetailsShow: 'عرض التفاصيل التقنية',
  errorDetailsHide: 'إخفاء التفاصيل التقنية',
  sendErrorLog: 'إرسال سجل الأخطاء',
  errorLogEmptyToast: 'لا يوجد سجل أخطاء بعد — لا شيء لمشاركته',
  // v6.10.2 (S-11) — the share FAILED on a non-empty log: a separate
  // message, so the user is never told the log is empty when it is not.
  errorLogShareFailedToast: 'تعذّرت مشاركة سجل الأخطاء — حاول مرة أخرى',

  // v3.0 — settings sub-pages (grouped, tappable sections)
  settingsGroupsSection: 'الأقسام',
  dataSection: 'البيانات والحذف',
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
  // 8.2.0 — ONE exposed original, from the video's More sheet: hand it to the
  // gallery app so he deletes it himself, with the app's own verified delete
  // as the fallback.
  leakOriginalRow: 'النسخة الأصلية في المعرض',
  leakOriginalRowHint:
    '‏«%1» ما زالت ظاهرة في معرض الهاتف. افتحها من تطبيق المعرض واحذفها بنفسك — النسخة داخل التطبيق تبقى كما هي',
  leakOriginalOpenedToast: 'حُذفت من المعرض؟ ارجع للتطبيق وسيزول التنبيه',
  leakOriginalGoneToast: 'النسخة الأصلية لم تعد موجودة — حُدِّث التنبيه',
  leakOriginalDeletedToast: 'تم حذف النسخة الأصلية من المعرض',
  leakOriginalA11y: 'فتح النسخة الأصلية في تطبيق المعرض',
  appOnlyLeakBadgeA11y: 'خاص بالتطبيق — نسخته الأصلية ما زالت في المعرض',

  // v3.5 — app-private vaults (الصور الخاصة)
  vaultImagesTitle: 'الصور الخاصة',
  vaultSubtitlePrivate: 'داخل التطبيق فقط',
  vaultAddImages: 'إضافة صور',
  vaultImagesEmptyTitle: 'لا توجد صور هنا بعد',
  vaultImagesEmptyBody:
    'اضغط «إضافة صور» واختر صورًا من المعرض — ستُنقل إلى داخل التطبيق وتُحذف نهائيًا من معرض الهاتف وأي تطبيق آخر. لا تظهر صور هذا المجلد في الريلز أبدًا ولا يُستورد شيء تلقائيًا',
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
  vaultImportTooLargeToast:
    '%1 صورة أكبر من ٥٠ ميجابايت — نُقلت إلى داخل التطبيق لكنها غير مشفّرة (حماية من توقف التطبيق)',
  vaultDeleteConfirmTitle: 'حذف نهائي',
  vaultDeleteDoneToast: 'تم الحذف نهائيًا',
  vaultDeleteFailedToast: 'تعذّر الحذف',
  vaultDecryptFailed: 'تعذّر فتح الصورة — قد تكون تالفة',
  vaultExportAction: 'إرجاع إلى المعرض',
  vaultExportDoneToast: 'أُعيد الملف إلى معرض الهاتف',
  // H-15 (تقرير المرحلة 6) — الإرجاع يعرض خيارًا صريحًا الآن بدل ترك نسخة
  // مكررة صامتة داخل الخزنة: نقل (حذف من الخزنة) أو نسخ (إبقاء).
  vaultExportAskTitle: 'إرجاع الملف إلى المعرض',
  vaultExportMoveBtn: 'نقل وحذف من الخزنة',
  vaultExportCopyBtn: 'نسخ مع الإبقاء في الخزنة',
  vaultExportCopyDoneToast: 'نُسخ الملف إلى معرض الهاتف وأُبقي في الخزنة',
  vaultExportFailedToast: 'تعذّرت إعادة الملف إلى المعرض',
  vaultOpenAction: 'مشاركة أو فتح',
  vaultBusyImporting: 'جارٍ النقل إلى داخل التطبيق',


  // ── 8.3.0 — نقل التخزين المشفّر للخارج ──────────────────────────────
  externalStorageRow: 'نقل التخزين المشفّر للخارج',
  externalStorageRowHint: 'فيديوهاتك المشفّرة في مجلد محايد على مساحة الهاتف بدل مساحة التطبيق',
  externalStorageTitle: 'نقل التخزين المشفّر',
  externalStorageIntro:
    'الفيديوهات المشفّرة تنتقل إلى مجلد محايد على مساحة الهاتف، فلا تُحسب داخل مساحة التطبيق. المجلد مخفي عن المعرض ولا يُفهرس.',
  externalStorageSettingsNote:
    'صلاحية «الوصول لكل الملفات» تُمنح من إعدادات أندرويد فقط، ويظهر التطبيق هناك باسم «Weather» (الإعدادات ← التطبيقات الخاصة ← الوصول لكل الملفات).',
  externalStoragePermGranted: 'الصلاحية ممنوحة',
  externalStoragePermMissing: 'الصلاحية غير ممنوحة — النقل لا يعمل بدونها',
  externalStoragePermButton: 'فتح إعدادات الوصول لكل الملفات',
  externalStoragePermOpened: 'افتح الصلاحية من الإعدادات ثم ارجع — تُقرأ الحالة من جديد',
  externalStorageTargetDir: 'مجلد الوجهة',
  externalStorageInternalTitle: 'داخل مساحة التطبيق',
  externalStorageExternalTitle: 'على مساحة الهاتف',
  externalStorageFreeLabel: 'المساحة المتاحة في الوجهة',
  externalStorageSkippedTitle: 'عناصر تبقى داخل التطبيق',
  externalStorageSkippedVideos: '%1 فيديو غير مشفّر يبقى داخل التطبيق',
  externalStorageSkippedPhotos: '%1 صورة أكبر من ٥٠ ميجابايت تبقى داخل التطبيق',
  externalStorageHoldNote: 'مجلد الملفات المحفوظة (myreels-hold) والملفات المؤقتة تبقى دائمًا داخل التطبيق.',
  externalStorageTrashNote: 'سلة المحذوفات تشغل %1 داخل التطبيق — فرّغها إن أردت مساحة أكبر.',
  externalStorageLastMove: (count: number, size: string) =>
    `${count} فيديو · ${size}`,
  externalStorageLastMoveNote:
    'ده عدّاد تاريخي: عدد الملفات اللي عملية النقل نفسها حوّلتها. مابيتغيرش بعد كده، ومابينقصش لما فيديو يتمسح، فمش بيقيس مكتبتك الحالية.',
  externalStorageLiveOutside: (count: number) =>
    `مشفّر ومكانه خارج التطبيق دلوقتي: ${count}`,
  externalStorageLiveOutsideUnknown: 'مش قادر أعدّ المشفّر اللي بره التطبيق دلوقتي.',
  externalStorageEncryptedAfterMove: (count: number) =>
    `${count} فيديو اتشفّر بعد آخر نقل، فمكانه بقى خارجي من لحظة تشفيره ومش محتاج نقل — عشان كده الرقمين مش متساويين.`,
  externalStorageCountsAgree: 'الرقمين متساويين: كل المشفّر عدّى على عملية النقل.',
  externalStorageCountsHistory: (moved: number) =>
    `العدّاد التاريخي (${moved}) أكبر من المشفّر الحالي، وده طبيعي: بيفضل شايل ملفات اتمسحت أو اتفك تشفيرها بعد كده.`,
  externalStorageEncryptionSetNote:
    'شاشة «التشفير» بتعدّ الفيديوهات الخاصة الظاهرة بس (مش المخفية ولا اللي مش معلّم «خاص بالتطبيق»)، فالرقم اللي فيها مش معناها إن كل حاجة جوه التطبيق مشفّرة.',
  externalStorageModeTitle: 'طريقة النقل',
  externalStorageModeCopyAll: 'نسخ الكل أولًا، ثم الحذف بعد التأكيد (الافتراضي)',
  externalStorageModeCopyAllHint:
    'كل فيديو يُنسخ ويتحقق منه، وتبقى النسخة الداخلية كما هي حتى تضغط زر الحذف بعد تجربة التشغيل.',
  externalStorageModePerFile: 'ملف بملف: نسخ وتحقق ثم حذف الأصل (اختياري)',
  externalStorageModePerFileHint:
    'يحتاج مساحة أقل، لكنه يحذف النسخة الداخلية بعد التحقق من كل ملف. لا يُختار تلقائيًا.',
  externalStorageStart: 'ابدأ النقل',
  externalStoragePause: 'إيقاف مؤقت',
  externalStorageResume: 'استكمال',
  externalStorageCancel: 'إلغاء',
  externalStorageProgress: 'جارٍ النقل %1 من %2 · %3 ميجابايت/ث',
  externalStorageNoAccess: 'لا يمكن بدء النقل قبل منح «الوصول لكل الملفات».',
  externalStorageNoSpace:
    'المساحة غير كافية: تحتاج %1 ميجابايت إضافية في الوجهة. المساحة المتاحة الآن %2 ميجابايت. لم يتم تغيير أي شيء، والنقل لم يبدأ.',
  externalStorageNoCandidates: 'لا توجد فيديوهات مشفّرة داخل التطبيق لنقلها.',
  externalStorageFoldersFailed: 'تعذّر تجهيز مجلد الوجهة — تحقق من الصلاحية والمساحة.',
  externalStorageFoldersBlocked:
    'مجلد الوجهة غير جاهز على هذا الهاتف، فالنقل متوقف قبل أن يبدأ. لم يُنقل أي فيديو ولم يُحذف أي أصل.',
  externalStorageDoneToast: 'نُقل %1 فيديو (%2) إلى مساحة الهاتف',
  externalStoragePausedToast: 'توقف النقل — يمكنك الاستكمال لاحقًا من نفس المكان',
  externalStorageBusyToast: 'فيه عملية تانية شغالة دلوقتي — استنى لما تخلص.',
  cleanupChangedToast: 'السجل اتغيّر بعد ما فتحت التأكيد — راجع الأرقام تاني.',
  cleanupUnreadableToast: 'مش قادر أقرا سجل النسخ، فمفيش حاجة اتمسحت.',
  cleanupLedgerWriteFailedToast: 'اتمسح جزء، بس مقدرتش أحدّث السجل — فوقفنا. راجع السجل قبل أي محاولة تانية.',
  externalStorageFailedToast: 'توقف النقل عند فيديو لم يجتز التحقق — لم يُحذف أي أصل',
  // 8.3.4 — the always-visible cleanup entry. Counts and sizes only: never a
  // video name or a file path on the summary.
  cleanupEntryTitle: 'النسخ الداخلية القديمة',
  cleanupEntryLedgerHeadline: (count: number, size: string) =>
    `${count} نسخة داخلية مسجّلة من نقل سابق (${size})`,
  cleanupEntryLedgerDetail:
    'دي صفوف مسجّلة من نقل سابق. الحذف بيتأكد لكل صف إن النسخة الخارجية موجودة وحجمها مطابق وإن الصف لسه بيشاور عليها — لكنه مابيفحصش محتوى النسخة. أي صف مش مطابق بيتخطى وبيظهر في السجل.',
  cleanupEntryUnreadableHeadline: 'مش قادر أقرا سجل النقل',
  cleanupEntryUnreadableDetail:
    'ده مش معناه إن مفيش نسخ داخلية — معناه إن التطبيق مش قادر يقرا السجل دلوقتي. الملفات اللي على الديسك ماتلمستش.',
  cleanupEntryPerFileHeadline: 'آخر نقل مسجّل كان بوضع «ملف بملف»',
  cleanupEntryPerFileDetail:
    'الوضع ده بيحذف الأصل الداخلي وقت النقل نفسه، فمابيسيبش سجل نسخ. ده وصف للسجل بس — أي نقل أقدم منه غير مؤكد.',
  cleanupEntryUnrecordedHeadline: 'آخر نقل مسجّل كان «نسخ الكل»، ومفيش سجل نسخ محفوظ',
  cleanupEntryUnrecordedDetail:
    'مش قادر أأكد إن التنظيف اتعمل ولا إن التحقق كامل، والحذف مقفول.',
  cleanupEntryCleanedHeadline: 'اتعمل تنظيف للنسخ الداخلية',
  cleanupEntryCleanedDetail:
    'السجل فاضي لأن آخر عملية تنظيف مسحت النسخ المسجّلة. التفاصيل تحت في سجل آخر عملية.',
  cleanupEntryRunUnconfirmedHeadline: 'فيه تشغيل نقل مسجّل من غير عدّاد ملفات',
  cleanupEntryRunUnconfirmedDetail:
    'ممكن يكون تشغيل اتقطع في النص قبل ما يكتب سجله، وساعتها ممكن يكون فيه أصل داخلي على الديسك من غير سجل. الحذف مقفول.',
  cleanupEntryNoRecordHeadline: 'مفيش سجل نقل على الجهاز ده',
  cleanupEntryNoRecordDetail:
    'يعني مفيش نسخ داخلية مسجّلة من نقل سابق. ده مش دليل إن فيه نسخ مخفية على الديسك.',
  cleanupEntryDropped: (count: number) => `${count} صف في سجل النقل مش مفهوم واتخطّى.`,
  cleanupEntryCandidates: (count: number) =>
    `${count} فيديو مشفّر لسه جوه مساحة التطبيق ومحتاج نقل.`,
  cleanupEntryLoadingHeadline: 'بقرا سجل النقل…',
  cleanupEntryLoadingDetail:
    'لسه ما وصلنيش اللي على الجهاز، فمش هقول حاجة عن النسخ الداخلية قبل كده.',
  cleanupEntryStateUnreadableHeadline: 'حالة آخر نقل مش مقروءة',
  cleanupEntryStateUnreadableDetail:
    'سجل النسخ فاضي، وحالة النقل نفسها مش مقروءة — يعني مش قادر أقول إن مفيش نسخ داخلية ولا إن فيه. الحذف مقفول.',
  cleanupEntryCandidatesUnknown:
    'مش قادر أعدّ الفيديوهات اللي لسه جوه مساحة التطبيق دلوقتي.',
  cleanupConfirmTitle: 'حذف النسخ الداخلية؟',
  cleanupConfirmBody: (count: number, size: string) =>
    `هيتم حذف النسخ الداخلية القديمة اللي ليها نسخة مشفّرة خارجية مطابقة في الحجم. التحقق من محتوى النسخة مش كامل. الحذف مبيرجعش.\n${count} ملف · ${size} هتتحرر.`,
  cleanupRunButton: 'راجع النسخ الداخلية',
  cleanupDoneToast: (deleted: number, size: string) => `اتمسح ${deleted} نسخة داخلية (${size})`,
  cleanupNothingDoneToast: (skipped: number) => `مفيش حاجة اتمسحت — ${skipped} ملف اتخطى`,
  cleanupLogTitle: 'سجل آخر عملية',
  cleanupLogLine: (date: string, deleted: number, size: string) =>
    `${date} · اتمسح ${deleted} نسخة (${size})`,
  cleanupLogSkippedLine: (count: number, reasons: string) => `اتخطى ${count} ملف: ${reasons}`,
  cleanupLogRemaining: (count: number) => `${count} فيديو لسه محتاج نقل بعد العملية.`,
  cleanupSkipExternalMissing: 'النسخة الخارجية مش موجودة',
  cleanupSkipSizeMismatch: 'الحجم مش مطابق',
  cleanupSkipRowMoved: 'الصف مابقاش بيشاور على النسخة',
  cleanupSkipDeleteFailed: 'الحذف فشل',
  cleanupSkipStillPresent: 'الملف لسه موجود',
  cleanupSkipInternalMissing: 'النسخة الداخلية مش موجودة أصلًا',
  cleanupSkipUnverifiable: 'الصف مش موثّق كفاية (بيانات ناقصة)',
  cleanupSkipDuplicate: 'الصف متكرر في السجل',
  cleanupSkipUnknown: 'سبب غير معروف',
  cleanupEntryRisk:
    'المخاطر: بعد الحذف النسخة الخارجية تبقى الوحيدة. لو الصلاحية اتشالت أو المجلد اتمسح أو الذاكرة اتفصلت، الفيديوهات تختفي من المكتبة لحد ما الملفات ترجع. مفيش رجوع من داخل التطبيق بعد الحذف.',
  cleanupEntryRollback:
    'الرجوع الوحيد المتاح هو النسخة الداخلية لو كانت موجودة فعلًا. بعد الحذف مفيش رجوع من داخل التطبيق.',
  cleanupEntryAction: 'راجع النسخ الداخلية',
  cleanupEntryActionLocked: 'مفيش نسخ داخلية مسجّلة جاهزة للحذف دلوقتي.',
  externalStorageConfirmDelete: 'تأكيد وحذف النسخ الداخلية القديمة',
  externalStorageConfirmDeleteHint:
    'شغّل بعض الفيديوهات من الخارج أولًا. الحذف لا يمسّ إلا النسخ التي تحقّقنا منها.',
  externalStorageConfirmDeleteTitle: 'حذف النسخ الداخلية',
  externalStorageConfirmDeleteBody:
    'سيتم حذف النسخ القديمة داخل مساحة التطبيق، وتبقى نسخة واحدة على مساحة الهاتف. لا يمكن الرجوع بعد الحذف.',
  externalStorageConfirmDeleteDone: 'حُذفت %1 نسخة داخلية (%2)',
  externalStorageConfirmDeleteLeft: 'بقيت %1 نسخة لم نتمكن من حذفها بأمان',
  externalStorageCleanupParts: 'تنظيف الملفات المتبقية',
  externalStorageCleanupDone: 'حُذف %1 ملف مؤقت (%2)',
  externalStorageCleanupNone: 'لا توجد ملفات متبقية',
  externalStorageLedgerCount: '%1 نسخة داخلية محفوظة بانتظار تأكيدك',
  externalStorageStateRunning: 'النقل جارٍ الآن',
  externalStorageStatePaused: 'النقل متوقف مؤقتًا',
  externalStorageStateCopyAll: 'اكتمل النسخ — بانتظار تأكيد الحذف',
  externalStorageStateDone: 'آخر نقل',
  externalStorageStateIdle: 'لم يبدأ النقل',
  externalStorageUnreachable: 'الوجهة غير مقروءة الآن (الصلاحية أو الذاكرة)',
  externalStorageDecoyHidden: 'غير متاح',

  // ── 8.3.0 — كاش التشغيل ─────────────────────────────────────────────
  playCacheTitle: 'كاش التشغيل',
  playCacheNote:
    'الفيديو المشفّر يُفكّ إلى ملف مؤقت أثناء التشغيل. كلما اتسع النطاق كان التنقل أسرع وازدادت المساحة المستخدمة.',
  playCacheWindowTitle: 'نطاق فك التشفير',
  playCachePresetOne: 'فيديو واحد قبل وواحد بعد (افتراضي)',
  playCachePresetTwo: 'فيديوهان قبل وفيديوهان بعد',
  playCachePresetThree: 'ثلاثة قبل وثلاثة بعد (أسرع وأكبر)',
  playCacheWarmTitle: 'فك التشفير قبل كلمة السر',
  playCacheWarmOff: 'إيقاف — أأمن (افتراضي)',
  playCacheWarmOne: 'فيديو واحد',
  playCacheWarmTwo: 'فيديوهان',
  playCacheAutoClearTitle: 'مسح الكاش المؤقت تلقائيًا عند الخروج أو القفل',
  playCacheAutoClearOn: 'مفعّل (افتراضي): لا يبقى ملف مفكوك بعد الخروج من التطبيق أو قفله.',
  playCacheAutoClearOff:
    'متوقف: يبقى الفيديو مفكوكًا في الكاش بعد الخروج من التطبيق حتى تقفله أو تمسحه يدويًا أو تعيد تشغيل التطبيق — هذا يقلل الخصوصية ويزيد المساحة.',
  playCacheSizeLabel: 'حجم الكاش المؤقت الآن',
  playCacheClearNow: 'مسح الكاش المؤقت الآن',
  playCacheClearedToast: 'حُرّر %1',
  playCacheNothingToast: 'لا يوجد كاش مؤقت لمسحه',
  playCacheInUseNote: 'الفيديو الذي يعمل الآن لا يُمسّ.',
  usageVaultVideos: 'فيديوهات الخزنة',
  usagePrivateVideos: 'فيديوهات خاصة بالتطبيق',
  usageVaultPhotos: 'صور الخزنة',
  usageHold: 'الملفات المحفوظة (hold)',
  usageTrash: 'سلة المحذوفات',
  usageVideoThumbs: 'صور مصغّرة مشفّرة',
  usagePlayCache: 'كاش التشغيل',
  usageVaultTmp: 'مؤقت المشاركة',
  usageThumbCache: 'كاش الصور المصغّرة',
  usageVaultThumbCache: 'كاش صور الخزنة',
  usageViewerCache: 'مؤقت عرض الصور',
  usageMediaCaches: 'مؤقت الفيديو',
  usageImageCaches: 'مؤقت الصور',
  usageShareCache: 'مؤقت المشاركة',
  usageExternalVault: 'خزنة خارجية (v)',
  usageExternalPrivate: 'خاص بالتطبيق خارجي (p)',
  usageExternalPhotos: 'صور خارجية (i)',

  // Accessibility labels
  a11yLikeButton: 'إعجاب بهذا الفيديو',
  a11yUnlikeButton: 'إلغاء الإعجاب بهذا الفيديو',
  a11yCommentsButton: 'عرض الملاحظات',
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
