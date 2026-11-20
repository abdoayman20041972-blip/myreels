#!/usr/bin/env node
/**
 * PART-1 audit tool (Phase 2 evidence): layer boundaries, import cycles,
 * unused exports, largest files, and cross-layer import counts — computed
 * from a regex import graph over every src .ts/.tsx file.
 *
 * Usage: node scripts/audit/part1-arch.mjs
 * Exit 0 always (report-only).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..', 'src');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) {
      walk(p, out);
    } else if (/\.(ts|tsx)$/.test(name)) {
      out.push(p);
    }
  }
  return out;
}

const files = walk(ROOT);
const isTest = (p) => p.includes('/__tests__/');
const layerOf = (p) => {
  const rel = relative(ROOT, p);
  if (rel.startsWith('app/')) return 'app';
  if (rel.startsWith('features/')) return 'features';
  if (rel.startsWith('services/')) return 'services';
  if (rel.startsWith('state/')) return 'state';
  if (rel.startsWith('data/')) return 'data';
  if (rel.startsWith('domain/')) return 'domain';
  if (rel.startsWith('ui/')) return 'ui';
  return 'root';
};

const IMPORT_RE = /(?:import|export)\s+(?:type\s+)?[^'";]*?from\s+['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)/g;
const ALIAS_RE = /^(@\/|\.\.?\/)/;

const graph = new Map(); // file -> Set<resolved file>
const importsOf = new Map(); // file -> [{spec, resolved, layer}]
const exportRe = /export\s+(?:async\s+)?(?:function|const|let|var|class|type|interface|enum)\s+([A-Za-z0-9_$]+)/g;
const exportsOf = new Map(); // file -> Set<name>

for (const file of files) {
  const src = readFileSync(file, 'utf8');
  const deps = new Set();
  const specs = [];
  let m;
  IMPORT_RE.lastIndex = 0;
  while ((m = IMPORT_RE.exec(src))) {
    const spec = m[1] ?? m[2] ?? m[3];
    if (!spec) continue;
    specs.push(spec);
    let resolved = null;
    if (spec.startsWith('@/')) {
      resolved = join(ROOT, spec.slice(2));
    } else if (spec.startsWith('.')) {
      resolved = join(file, '..', spec);
    }
    if (resolved) {
      for (const ext of ['', '.ts', '.tsx', '/index.ts']) {
        try {
          const cand = resolved + ext;
          if (statSync(cand).isFile()) { resolved = cand; break; }
        } catch { /* keep trying */ }
      }
      if (resolved && files.includes(resolved)) deps.add(resolved);
    }
  }
  graph.set(file, deps);
  importsOf.set(file, specs);
  const names = new Set();
  exportRe.lastIndex = 0;
  while ((m = exportRe.exec(src))) names.add(m[1]);
  exportsOf.set(file, names);
}

// ── 1. Layer violations: domain must stay pure (no ui/app/features/state; ──
// services/data/state must not import app/; ui must not import app/features.
console.log('== Layer violations ==');
const RULES = [
  { from: 'domain', banned: ['ui', 'app', 'features', 'state', 'services'], why: 'domain must be pure logic' },
  { from: 'data', banned: ['app', 'features', 'ui'], why: 'data must not import UI' },
  { from: 'ui', banned: ['app', 'features'], why: 'ui primitives must not import screens' },
  { from: 'state', banned: ['app', 'features'], why: 'stores must not import screens' },
];
let violations = 0;
for (const [file, deps] of graph) {
  const from = layerOf(file);
  for (const rule of RULES) {
    if (from !== rule.from) continue;
    for (const dep of deps) {
      const to = layerOf(dep);
      if (rule.banned.includes(to)) {
        const spec = (importsOf.get(file) || []).find((s) => s.endsWith(relative(ROOT, dep).replace(/\.tsx?$/, '')) || s.includes(relative(ROOT, dep).split('/')[0]));
        const typeOnly = /import\s+type\s/.test(
          readFileSync(file, 'utf8').split('\n').find((l) => l.includes(relative(ROOT, dep).replace(/^.*\//, ''))) || '',
        );
        console.log(`${rule.from} -> ${to}: ${relative(ROOT, file)} imports ${relative(ROOT, dep)}${typeOnly ? ' [type-only]' : ''}`);
        violations += 1;
      }
    }
  }
}
console.log(violations === 0 ? 'NONE' : `${violations} violation(s)`);

// ── 2. Import cycles ──
console.log('\n== Import cycles (SCCs > 1) ==');
const index = new Map([...graph.keys()].map((f, i) => [f, i]));
const adj = [...graph.keys()].map((f) => [...graph.get(f)].map((d) => index.get(d)).filter((x) => x != null));
// Tarjan
const n = adj.length;
const stack = [], onStack = new Array(n).fill(false), ids = new Array(n).fill(-1), low = new Array(n).fill(0);
let id = 0; const sccs = [];
function dfs(u) {
  ids[u] = low[u] = id++; stack.push(u); onStack[u] = true;
  for (const v of adj[u]) {
    if (ids[v] === -1) { dfs(v); low[u] = Math.min(low[u], low[v]); }
    else if (onStack[v]) low[u] = Math.min(low[u], ids[v]);
  }
  if (low[u] === ids[u]) {
    const comp = [];
    for (let v = stack.pop(); ; v = stack.pop()) { onStack[v] = false; comp.push(v); if (v === u) break; }
    if (comp.length > 1) sccs.push(comp);
  }
}
for (let i = 0; i < n; i++) if (ids[i] === -1) dfs(i);
if (sccs.length === 0) console.log('NONE');
for (const comp of sccs) console.log(comp.map((i) => relative(ROOT, [...graph.keys()][i])).join(' <-> '));

// ── 3. Exports never referenced anywhere else ──
// Conservative: a name counts as used when its word form appears in ANY other
// file (named import, namespace member access, dynamic-import property, test,
// or re-export). Only truly orphaned names are reported.
console.log('\n== Exports never referenced by another file ==');
const allSources = files.map((f) => ({ f, src: readFileSync(f, 'utf8') }));
let unusedCount = 0;
for (const { f, src } of allSources) {
  if (isTest(f)) continue;
  const names = exportsOf.get(f) ?? new Set();
  for (const name of names) {
    const re = new RegExp(`\\b${name}\\b`);
    const usedElsewhere = allSources.some(({ f: g, src: s }) => g !== f && re.test(s));
    if (!usedElsewhere) {
      unusedCount += 1;
      console.log(`${relative(ROOT, f)}: ${name}`);
    }
  }
}
console.log(`total: ${unusedCount}`);

// ── 4. Largest files ──
console.log('\n== 15 largest files (LOC) ==');
const sizes = files.map((f) => ({ f: relative(ROOT, f), loc: readFileSync(f, 'utf8').split('\n').length }));
sizes.sort((a, b) => b.loc - a.loc);
for (const s of sizes.slice(0, 15)) console.log(`${String(s.loc).padStart(5)}  ${s.f}`);

// ── 5. Cross-layer import counts ──
console.log('\n== Import counts by source->target layer ==');
const counts = new Map();
for (const [file, deps] of graph) {
  for (const dep of deps) {
    const key = `${layerOf(file)} -> ${layerOf(dep)}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
}
for (const [k, v] of [...counts.entries()].sort()) console.log(`${k}: ${v}`);
