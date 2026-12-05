#!/usr/bin/env node
// Stop hook for Claude Code: a ticked acceptance criterion is checked, not
// trusted. Silent in every other case.
//
// A task file (tasks/*.md with status: in_progress) may end an acceptance
// criterion with a command in backticks after "check:":
//   - [x] The quote form sends. check: `pnpm test -- quote`
// A tick is the agent's claim that the proof ran. When the agent ends a turn,
// the command behind every TICKED criterion runs from the project root, and
// one failure blocks the stop with the command and its last lines. Unticked
// criteria are not claimed yet, so nothing runs for them: a half-done task can
// still end a turn to ask the owner something.
//
// Nothing runs when: no task is in progress; the task is not this session's
// (its id is not in this session's transcript, or its file was last written
// before this session began); the task's latest Notes entry starts with NEXT:
// (the handoff rule leaves status in_progress); no ticked criterion carries a
// check; or Claude Code is already continuing because this hook blocked once.
//
// A check command comes from a file in the repo, so it goes through the kit's
// command guards first (guards.mjs); a command a guard would stop is reported,
// not run. On Windows the command runs in Git Bash when one is installed, as
// the agent's own Bash tool does, so quotes mean what the agent meant.
// Claude Code only: Codex has no stop event in this plugin's wiring.
// ponytail: between the tick and the task close, every turn end re-runs the
// ticked commands; cache by file mtime if that ever costs real time.
import { readFileSync, readdirSync, existsSync, statSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { analyze, message, ownGuards, changesLive, LIVE_REFUSAL } from './guards.mjs';
import { runShell, tail } from './shell.mjs';

let input = {};
try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch {}
// stop_hook_active is set when ANY stop hook blocked. Step aside only when this hook blocked last (one retry, no
// loop); after another hook's block (the hand-off check, the task page) the ticked checks still run.
const stamp = join(tmpdir(), `ownercode-proof-check-${createHash('sha256').update(String(input.session_id || input.transcript_path || '')).digest('hex').slice(0, 16)}`);
const ownBlock = existsSync(stamp);
try { rmSync(stamp, { force: true }); } catch {}
if (input.stop_hook_active && ownBlock) process.exit(0);

const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
const dir = join(root, 'tasks');
if (!existsSync(dir)) process.exit(0);

// Tasks in progress first; the transcript (large) is read only when one exists.
const working = [];
for (const f of readdirSync(dir).filter((n) => n.endsWith('.md'))) {
  let text;
  try { text = readFileSync(join(dir, f), 'utf8'); } catch { continue; }
  const head = text.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/)?.[1] || '';
  if (!/^status:\s*["']?in_progress\b/m.test(head)) continue;
  const id = head.match(/^id:\s*["']?([^"'\r\n#]+?)["']?\s*(?:#.*)?$/m)?.[1].trim() || f.replace(/\.md$/, '');
  working.push({ id, f, text, mtime: statSync(join(dir, f)).mtimeMs });
}
if (!working.length) process.exit(0);

// This session's task: named in its transcript, and written since the session began.
let transcript = '', began = 0;
try { transcript = readFileSync(input.transcript_path, 'utf8'); began = statSync(input.transcript_path).birthtimeMs || 0; } catch {}
if (!transcript) process.exit(0);
const open = working.filter((t) => (transcript.includes(t.id) || transcript.includes(t.f)) && t.mtime >= began - 1000);
if (open.length !== 1) process.exit(0); // none, or two tasks: not this hook's call
const task = open[0];

// The latest Notes entry decides a handoff; an old NEXT: from a past session does not switch the hook off.
const lastNote = task.text.slice(task.text.lastIndexOf('\n### ') + 1);
if (/^\s*(?:-\s*)?NEXT:/m.test(lastNote)) process.exit(0);
const checks = [...task.text.matchAll(/^\s*-\s*\[[xX]\].*?\bcheck:\s*`([^`]+)`/gm)].map((m) => m[1]);
if (!checks.length) process.exit(0);

const run = (cmd) => runShell(cmd, root);

const started = Date.now(), failed = [], skipped = [];
for (const cmd of checks) {
  if (Date.now() - started > 480_000) { skipped.push(cmd); continue; } // stay under the hook's own timeout
  const guard = process.env.OWNERCODE_GUARDS === 'off' || ownGuards(root) ? null : analyze(cmd, root);
  if (guard) { failed.push(`- \`${cmd}\` -> not run: ${message(guard).split('\n')[0]}`); continue; }
  // Nobody watches a turn end, so a check that deploys or merges would act live each time.
  if (changesLive(cmd, root)) { failed.push(`- \`${cmd}\` -> not run: ${LIVE_REFUSAL}`); continue; }
  const r = run(cmd);
  if (r.status === 0) continue;
  const out = tail(r);
  failed.push(`- \`${cmd}\` -> ${r.error ? r.error.code || r.error.message : `exit ${r.status}`}${out ? `\n${out}` : ''}`);
}
if (!failed.length && !skipped.length) process.exit(0);
const reason = [
  `Task ${task.id} is in_progress and ${failed.length} of ${checks.length} ticked checks fail (a tick claims the proof ran):`,
  ...failed,
  ...(skipped.length ? [`Not run (out of time): ${skipped.map((c) => `\`${c}\``).join(', ')}. Run them yourself.`] : []),
  'Fix the cause and run the check again, or untick the criterion until it passes. If you must stop before done, add a dated Notes entry whose first line starts with NEXT: and the exact next action; the task stays in_progress and this check steps aside.',
].join('\n');
try { writeFileSync(stamp, '1'); } catch {}
console.log(JSON.stringify({ decision: 'block', reason }));
