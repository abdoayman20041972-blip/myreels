#!/usr/bin/env node
/**
 * Audit tool (F-20 evidence): secret-pattern scan over every TRACKED file
 * plus every blob in the ENTIRE git history. Prints any hit REDACTED (first
 * 4 characters + location only) and exits nonzero when a real secret is
 * found, so it can gate CI if desired.
 *
 * Usage: node scripts/audit/secrets-scan.js
 */
const { execFileSync, spawnSync } = require('child_process');

const PATTERNS = [
  { name: 'GitHub token', re: /gh[pousr]_[A-Za-z0-9]{36,}/g },
  { name: 'OpenAI-style key', re: /\bsk-[A-Za-z0-9]{20,}/g },
  { name: 'AWS access key id', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'Slack token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/g },
  { name: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: 'Private key block', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g },
  {
    name: 'Expo token literal',
    re: /["']?Expo[_ -]?Token["']?\s*[:=]\s*["'][A-Za-z0-9_-]{20,}["']/gi,
  },
  {
    // Generic assignments — reviewed by hand before counting as a hit.
    name: 'generic secret assignment',
    re: /\b(token|secret|password|passwd|api[_-]?key)\b["']?\s*[:=]\s*["'][^"'\s]{12,}["']/gi,
  },
];

const KNOWN_FALSE_POSITIVES = [
  // Key NAME constants from the removed download feature (settingsRepo
  // history) — names, not values.
  /^['"][a-z_]+(_salt|_hash|_token|_key|_secret)['"]$/i,
];

function scanBuffer(label, text, findings) {
  for (const { name, re } of PATTERNS) {
    re.lastIndex = 0;
    let match;
    while ((match = re.exec(text)) !== null) {
      const raw = match[0];
      if (KNOWN_FALSE_POSITIVES.some((fp) => fp.test(raw))) {
        continue;
      }
      findings.push({ name, label, redacted: `${raw.slice(0, 4)}…(${raw.length} chars)` });
    }
  }
}

function main() {
  const findings = [];

  // 1) Tracked files in the working tree.
  const tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);
  for (const file of tracked) {
    let content;
    try {
      content = execFileSync('git', ['show', `HEAD:${file}`], {
        encoding: 'latin1',
        maxBuffer: 64 * 1024 * 1024,
      });
    } catch {
      continue; // new/binary file not in HEAD
    }
    scanBuffer(`file:${file}`, content, findings);
  }

  // 2) Every blob that ever existed in history.
  const objects = execFileSync('git', ['rev-list', '--all', '--objects'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\n')
    .filter(Boolean);
  const hashes = objects.map((line) => line.split(' ')[0]);
  const batch = spawnSync('git', ['cat-file', '--batch'], {
    input: `${hashes.join('\n')}\n`,
    encoding: 'latin1',
    maxBuffer: 512 * 1024 * 1024,
  });
  if (batch.status !== 0) {
    console.error('git cat-file --batch failed:', String(batch.stderr).slice(0, 300));
    process.exit(2);
  }
  let blobCount = 0;
  const chunks = String(batch.stdout).split('\n');
  let i = 0;
  while (i < chunks.length) {
    const header = chunks[i];
    if (!header) {
      i += 1;
      continue;
    }
    const [hash, type, sizeStr] = header.split(' ');
    if (type === 'blob') {
      blobCount += 1;
      const size = Number(sizeStr);
      // Reassemble the blob content: everything until the blank line that
      // precedes the next header. cat-file does not escape content, so we
      // scan line-wise (none of our patterns span newline boundaries).
      const lines = [];
      i += 1;
      let consumed = 0;
      while (i < chunks.length && consumed <= size) {
        lines.push(chunks[i]);
        consumed += chunks[i].length + 1;
        i += 1;
      }
      scanBuffer(`blob:${hash}`, lines.join('\n'), findings);
    } else {
      i += 1;
    }
  }

  console.log(`Scanned ${tracked.length} tracked files and ${blobCount} history blobs.`);
  if (findings.length === 0) {
    console.log('RESULT: no secret-pattern hits.');
    return;
  }
  for (const f of findings) {
    console.log(`HIT [${f.name}] at ${f.label}: ${f.redacted}`);
  }
  console.log(`RESULT: ${findings.length} hit(s) — review required.`);
  process.exit(1);
}

main();
