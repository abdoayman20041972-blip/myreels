/**
 * 8.0.0 — verdict on a private copy of a gallery video (PURE logic).
 * A copy is accepted ONLY with a positive signal: its size equals a known
 * source size, or its probed duration matches a known source duration. A
 * known mismatch on either rejects. With neither signal available the copy is
 * rejected whatever the video length: the move fails safely and the original
 * stays where it is.
 */
export function judgeCopy(input: {
  copyBytes: number | null;
  sourceBytes: number | null;
  probeMs: number;
  expectedMs: number;
}): { ok: boolean; reason?: string } {
  const { copyBytes, sourceBytes, probeMs, expectedMs } = input;
  const sizeKnown = sourceBytes != null && sourceBytes > 0;
  if (sizeKnown && copyBytes !== sourceBytes) {
    return { ok: false, reason: `size mismatch (copy ${copyBytes}, source ${sourceBytes})` };
  }
  const durationKnown = probeMs > 0 && expectedMs > 0;
  if (durationKnown) {
    const tolerance = Math.max(2000, expectedMs * 0.1);
    if (Math.abs(probeMs - expectedMs) > tolerance) {
      return { ok: false, reason: `duration mismatch (copy ${probeMs}ms, source ${expectedMs}ms)` };
    }
  }
  if (sizeKnown || durationKnown) {
    return { ok: true };
  }
  return { ok: false, reason: 'unverifiable copy (no size, no duration)' };
}
