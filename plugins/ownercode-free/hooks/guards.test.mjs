#!/usr/bin/env node
// Cases for the live-data guard (guards.mjs). Silent when every case is right; exit 1 otherwise.
//   node guards.test.mjs
// scripts/paid.mjs check runs it from the packed plugin.
import { mkdtempSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analyze } from './guards.mjs';

const BLOCK = [
  'npx wrangler d1 execute DB --remote --command "DROP TABLE jobs"',
  'npx wrangler d1 execute DB --remote --command "DELETE FROM jobs"',
  'npx wrangler d1 execute DB --remote --command="UPDATE jobs SET price = 0"',
  'npx wrangler d1 execute DB --remote --command "TRUNCATE jobs"',
  'npx wrangler d1 execute DB --remote --file wipe.sql',
  'npx wrangler d1 delete my-db',
  'wrangler delete',
  'npx wrangler r2 bucket delete photos',
  'npx wrangler kv key delete --remote k',
  'npx wrangler d1 time-travel restore DB --timestamp 2026-12-01',
  'npx wrangler pages deployment delete abc --force',
  'cd app && npx wrangler d1 execute DB --remote --command "DELETE FROM jobs"',
  'bash -c "npx wrangler d1 execute DB --remote --command \'DROP TABLE jobs\'"',
  'pnpm exec wrangler d1 delete my-db',
];
const ALLOW = [
  'git status',
  'git push --force origin main',
  'git reset --hard',
  'cat .env',
  'npx wrangler deploy',
  'npx wrangler rollback',
  'npx wrangler secret put KEY',
  'npx wrangler d1 migrations apply DB --remote',
  'npx wrangler d1 execute DB --remote --command "DELETE FROM jobs WHERE id = 3"',
  'npx wrangler d1 execute DB --local --command "DROP TABLE jobs"',
  'npx wrangler d1 execute DB --remote --command "SELECT * FROM jobs"',
  'npx wrangler kv key delete --local k',
  'npx wrangler pages deployment delete abc',
  'npx wrangler d1 execute DB --remote --file ok.sql',
  'BYPASS_CLOUD_GUARD=1 npx wrangler d1 delete my-db',
  'echo "wrangler delete is blocked"',
];

export function runCases() {
  const dir = mkdtempSync(join(tmpdir(), 'ownercode-guard-'));
  try {
    writeFileSync(join(dir, 'wipe.sql'), 'DELETE FROM jobs;\n');
    writeFileSync(join(dir, 'ok.sql'), 'INSERT INTO jobs (id) VALUES (1);\n');
    const out = [];
    for (const c of BLOCK) out.push({ command: c, expect: 'block', got: analyze(c, dir) ? 'block' : 'allow' });
    for (const c of ALLOW) out.push({ command: c, expect: 'allow', got: analyze(c, dir) ? 'block' : 'allow' });
    // The hook itself, run the way Claude Code runs it.
    const hook = fileURLToPath(new URL('./guards.mjs', import.meta.url));
    const run = (command, env = {}) => spawnSync(process.execPath, [hook], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: dir }), encoding: 'utf8', windowsHide: true, env: { ...process.env, OWNERCODE_GUARDS: '', ...env } });
    const blocked = run('npx wrangler d1 delete my-db');
    out.push({ command: 'hook: wrangler d1 delete', expect: 'block', got: blocked.status === 2 && /^BLOCK:/m.test(blocked.stderr) ? 'block' : 'allow' });
    out.push({ command: 'hook: git status', expect: 'allow', got: run('git status').status === 0 ? 'allow' : 'block' });
    out.push({ command: 'hook: OWNERCODE_GUARDS=off', expect: 'allow', got: run('npx wrangler d1 delete my-db', { OWNERCODE_GUARDS: 'off' }).status === 0 ? 'allow' : 'block' });
    return out.map((r) => ({ ...r, verdict: r.got === r.expect ? 'ok' : r.expect === 'block' ? 'HOLE' : 'WRONG BLOCK' }));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const bad = runCases().filter((r) => r.verdict !== 'ok');
  for (const r of bad) console.log(`${r.verdict}: ${r.command} gave ${r.got}, expected ${r.expect}`);
  process.exit(bad.length ? 1 : 0);
}
