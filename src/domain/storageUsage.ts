/** Fraction (0..1) of the device storage in use; null when unknown. */
export function usedFraction(totalBytes: number, freeBytes: number): number | null {
  if (!(totalBytes > 0) || !(freeBytes >= 0) || freeBytes > totalBytes) {
    return null;
  }
  return (totalBytes - freeBytes) / totalBytes;
}
