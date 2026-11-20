#!/usr/bin/env node
/**
 * Audit tool (F-13 evidence): synthetic benchmarks for the heaviest PURE
 * logic at 1x / 10x / 100x realistic volume. Pure domain modules are
 * imported straight from the TS source via Node type stripping (they have
 * no runtime imports outside domain/).
 *
 *  - bytesToBase64 (domain/vaultCrypto): the JS base64 codec used by grid
 *    thumbnails; report ms and the growth shape (expect linear time).
 *  - findLeakedOriginals (domain/leakScan): the sync-time gallery-leak scan;
 *    expect linear (Map-indexed) growth.
 *
 * Usage: node --import ./scripts/audit/register-ts-resolve.mjs scripts/audit/bench.mjs [--quick]
 *   (--quick skips the 50 MB case)
 *
 * PART-2 note: the sources now use extensionless relative imports (TS
 * 'bundler' resolution), which Node type-stripping cannot resolve alone —
 * hence the register-ts-resolve.mjs resolve hook (added by the Part-2 audit
 * after this tool crashed with ERR_MODULE_NOT_FOUND for './relink').
 */
import { bytesToBase64, bytesToHex } from '../../src/domain/vaultCrypto.ts';
import { findLeakedOriginals } from '../../src/domain/leakScan.ts';

const quick = process.argv.includes('--quick');

function fmtMs(nsBigint) {
  return `${(Number(nsBigint) / 1e6).toFixed(1)} ms`;
}

console.log('== findLeakedOriginals (gallery-leak scan) ==');
for (const n of [500, 5_000, 50_000]) {
  const collected = new Map();
  const rows = [];
  for (let i = 0; i < n; i += 1) {
    collected.set(`asset-${i}`, {
      id: `asset-${i}`,
      filename: `v${i}.mp4`,
      durationMs: 1000 + (i % 900),
      width: 1080,
      height: 1920,
    });
    rows.push({
      id: `row-${i}`,
      uri: `content://media/${i}`,
      filename: `v${i}.mp4`,
      folder_id: 'cam',
      storage: 'gallery',
      duration_ms: 1000 + (i % 900),
      width: 1080,
      height: 1920,
      file_created_at: 1,
      file_modified_at: 1,
      added_to_library_at: 1,
      is_missing: 0,
      is_hidden: 0,
      is_private: i % 10 === 0 ? 1 : 0, // 10% private rows to match against
      watched_ms: 0,
      is_seen: 0,
      seen_at: null,
      liked: 0,
      liked_at: null,
      playback_rate: 1,
      playback_rate_custom: 0,
      category: null,
      custom_name: null,
    });
  }
  const t0 = process.hrtime.bigint();
  const leaks = findLeakedOriginals(collected, rows);
  const t1 = process.hrtime.bigint();
  console.log(`  ${String(n).padStart(6)} assets x ${String(n).padStart(6)} rows -> ${fmtMs(t1 - t0)} (${leaks.length} leaks)`);
}

console.log('== bytesToHex (16-byte nonce, 10k reps) ==');
{
  const nonce = new Uint8Array(16).fill(0x2a);
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < 10_000; i += 1) bytesToHex(nonce);
  const t1 = process.hrtime.bigint();
  console.log(`  10,000 hex encodes -> ${fmtMs(t1 - t0)}`);
}

console.log('== bytesToBase64 (chunked JS codec — LAST: the 50 MB case is expected to OOM) ==');
for (const mb of [1, 10, ...(quick ? [] : [50])]) {
  const size = mb * 1024 * 1024;
  const buf = new Uint8Array(size);
  for (let i = 0; i < size; i += 4096) buf[i] = i & 0xff; // sparse but nonzero
  if (mb === 50) {
    console.log('  attempting 50 MB (documented F-13: Node heap OOM at the 2 GB default)…');
  }
  const t0 = process.hrtime.bigint();
  const out = bytesToBase64(buf);
  const t1 = process.hrtime.bigint();
  const heap = Math.round(process.memoryUsage().heapUsed / 1024 / 1024);
  console.log(`  ${String(mb).padStart(3)} MB -> ${fmtMs(t1 - t0)} (out ${out.length} chars, heap ${heap} MB)`);
}

console.log('\nGrowth shape: compare each 10x step — linear logic multiplies by ~10x.');
