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
  save: 'حفظ',
  delete: 'حذف',
  edit: 'تعديل',
  send: 'إرسال',
  close: 'إغلاق',
  ok: 'حسناً',

  // Feed
  unseen: 'غير مشاهد',
  all: 'الكل',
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
  mute: 'كتم',
  unmute: 'إلغاء الكتم',
  cleanMode: 'الشاشة الخالية',
  exitCleanMode: 'إظهار الواجهة',
  more: 'المزيد',
  markUnseen: 'تعليم كغير مشاهدة',
  videoInfo: 'معلومات الفيديو',
  speedShortcut: 'السرعة',
  infoFilename: 'اسم الملف',
  infoFolder: 'المجلد',
  infoDuration: 'المدة',
  infoResolution: 'الدقة',
  infoDate: 'التاريخ',
  markedUnseenToast: 'تم تعليم الفيديو كغير مشاهدة',
  shareStartedToast: 'جارٍ تحضير الملف للمشاركة…',
  shareDoneToast: 'تمت المشاركة',
  shareFailedToast: 'تعذرت المشاركة',
  like: 'إعجاب',
  unlike: 'إلغاء الإعجاب',
  loadingFeed: 'جارٍ التحميل…',

  // Empty states
  emptyGeneral: 'لا توجد فيديوهات بعد. اسمح بالوصول للمعرض أو أعد فحص المكتبة.',
  emptyFolder: 'لا توجد فيديوهات في هذا المجلد.',
  emptyLiked: 'لم تعجب بأي فيديو بعد. اضغط على القلب في الفيد.',
  emptyUnseenFolder: 'شاهدت كل فيديوهات هذا المجلد.',
  emptyUnseenGeneral:
    'شاهدت كل الفيديوهات. عطّل «إخفاء المشاهدة» من الإعدادات أو أعد تعيين سجل المشاهدة.',

  // Comments
  deleteCommentTitle: 'حذف التعليق',
  deleteCommentBody: 'هل تريد حذف هذا التعليق؟',
  editComment: 'تعديل التعليق',
  commentEmptyHint: 'اكتب شيئاً أولاً',
  commentTooLong: 'التعليق أطول من 2000 حرف',

  // Folders
  foldersTitle: 'المجلدات',
  videosCount: 'فيديو',
  unseenCount: 'غير مشاهد',
  rescan: 'إعادة فحص المعرض',
  rescaning: 'جارٍ فحص المعرض…',
  emptyLibrary: 'لا توجد فيديوهات في المكتبة',
  emptyLibraryHint: 'أضف فيديوهات للهاتف ثم أعد الفحص',
  filterAll: 'الكل',
  filterUnseen: 'غير مشاهد',
  filterLiked: 'المعجب بها',
  commentBadge: 'فيديو عليه ملاحظة',
  unseenDot: 'غير مشاهد',
  likedBadge: 'معجب به',

  // Search (Phase 5)
  searchPlaceholder: 'بحث في الفيديوهات',
  searchResults: 'النتائج',
  searchEmpty: 'لا توجد نتائج مطابقة',
  a11yClearSearch: 'مسح البحث',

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
  gestureSeekHint: 'تقديم أو تأخير بمقدار يتناسب مع طول الفيديو',
  gesturePinchTitle: 'قرص بإصبعين',
  gesturePinchHint: 'تكبير حتى 4x مع سحب للتحريك',

  // Folder detail
  runFolder: 'تشغيل',

  // Settings
  settingsTitle: 'الإعدادات',
  playbackSection: 'التشغيل',
  muteSetting: 'كتم الصوت',
  muteSettingHint: 'تشغيل جميع الفيديوهات بدون صوت',
  hapticsSetting: 'الاهتزاز',
  hapticsSettingHint: 'اهتزاز خفيف عند الإعجاب والمشاركة والاختيار',
  hideWatchedSetting: 'إخفاء المشاهدة',
  hideWatchedSettingHint: 'عرض غير المشاهدة فقط في الفيد الرئيسي',
  defaultSpeedSetting: 'السرعة الافتراضية',
  defaultSpeedSettingHint: 'تُطبّق على الفيديوهات التي لم تتغيّر سرعتها بنفسك',
  permissionSection: 'الوصول للفيديوهات',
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
  resetWatch: 'إعادة تعيين سجل المشاهدة',
  resetWatchConfirmTitle: 'إعادة تعيين سجل المشاهدة',
  resetWatchConfirmBody:
    'ستصبح كل الفيديوهات غير مشاهدة. الإعجابات والتعليقات لن تتأثر. هل تريد المتابعة؟',
  resetDoneToast: 'تم إعادة تعيين سجل المشاهدة',
  aboutSection: 'حول التطبيق',
  versionLabel: 'الإصدار',
  rescanDoneToast: 'تم فحص المكتبة',
  syncFailedToast: 'تعذّر فحص المكتبة',
  syncBusyToast: 'الفحص قيد التنفيذ بالفعل',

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

  // Accessibility labels
  a11yLikeButton: 'إعجاب بهذا الفيديو',
  a11yUnlikeButton: 'إلغاء الإعجاب بهذا الفيديو',
  a11yCommentsButton: 'عرض التعليقات',
  a11yShareButton: 'مشاركة هذا الفيديو',
  a11yCleanModeButton: 'تشغيل الشاشة الخالية',
  a11yExitCleanModeButton: 'إظهار الواجهة',
  a11yMoreButton: 'خيارات إضافية',
  a11yMuteButton: 'كتم الصوت',
  a11yUnmuteButton: 'إلغاء كتم الصوت',
  a11ySpeedChip: 'تغيير سرعة التشغيل',
  a11yFullscreenButton: 'عرض بملء الشاشة',
  a11yPlayPause: 'تشغيل أو إيقاف',
} as const;
