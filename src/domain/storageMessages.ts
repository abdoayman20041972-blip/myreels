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
 * «المساحة غير كافية: تحتاج 812 ميجابايت إضافية…». `freeBytes` NaN (the volume
 * cannot be measured) reads as zero available, which is the honest answer: the
 * migration refuses to start rather than filling the phone.
 */
export function missingSpaceMessage(requiredBytes: number, freeBytes: number): string {
  const free = Number.isFinite(freeBytes) ? freeBytes : 0;
  const missing = Math.max(0, requiredBytes - free);
  return `المساحة غير كافية: تحتاج ${megabytes(missing)} ميجابايت إضافية في الوجهة. المساحة المتاحة الآن ${megabytes(free)} ميجابايت. لم يتم تغيير أي شيء، والنقل لم يبدأ.`;
}
