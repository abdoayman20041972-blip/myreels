/**
 * 8.3.0 — Arabic byte/MB wording for the storage screens (PURE).
 *
 * The storage migration talks in megabytes because that is the unit of the one
 * number that matters: how much MORE room the destination needs before anything
 * may start. The sentence is built here, once, so the toast and the warning on
 * the screen can never disagree.
 */

/** 1_234_567 -> "1.2" (megabytes, one decimal). NaN/negative -> "—". */
export function megabytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '—';
  }
  const mb = bytes / (1024 * 1024);
  if (mb >= 100) {
    return String(Math.round(mb));
  }
  return String(Math.round(mb * 10) / 10);
}

/**
 * «المساحة غير كافية: تحتاج 812 ميجابايت إضافية…».
 *
 * 8.3.1 — an unmeasurable destination (NaN) is NOT zero available. Saying
 * «المساحة المتاحة الآن 0 ميجابايت» on a phone with 47 GB free sent the user
 * looking for space he already had, so the two cases read differently now.
 */
export function missingSpaceMessage(requiredBytes: number, freeBytes: number): string {
  if (!Number.isFinite(freeBytes)) {
    return `تعذّر قياس المساحة المتاحة في الوجهة، فلم يبدأ النقل. المطلوب ${megabytes(requiredBytes)} ميجابايت. تحقق من صلاحية «الوصول لكل الملفات» ثم أعد فتح الشاشة.`;
  }
  const free = Math.max(0, freeBytes);
  const missing = Math.max(0, requiredBytes - free);
  return `المساحة غير كافية: تحتاج ${megabytes(missing)} ميجابايت إضافية في الوجهة. المساحة المتاحة الآن ${megabytes(free)} ميجابايت. لم يتم تغيير أي شيء، والنقل لم يبدأ.`;
}
