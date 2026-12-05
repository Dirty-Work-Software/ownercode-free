#!/usr/bin/env node
// Stop hook for Claude Code: a session that changed task files keeps the
// repo's task page true. Silent unless the repo commits
// tasks/board/board.config.json (see task-page.mjs) and this session changed a task.
//
// Read from this session's transcript and its helpers' transcripts
// (<transcript>/subagents/**/*.jsonl), merged in time order:
// - a task edit: Edit, Write, MultiEdit or NotebookEdit of tasks/NNN-*.md or
//   tasks/archive/NNN-*.md in THIS repo (the edited file's own repo, found from
//   its path, so a nested worktree's files belong to that worktree), or a shell
//   command that names tasks/NNN-... AND writes (git mv, mv, cp, rm, tee,
//   sed -i, a > redirect into tasks/, Set-Content, ...); tasks/README.md,
//   tasks/lessons.md and reading a task file with cat are not edits;
// - a publish: an Artifact publish (no other action, no asset upload) with the
//   manifest's url;
// - a read-back: an ArtifactData call with the manifest's url and one of its
//   inbox collections.
// A call whose result came back as an error does not count.
// Blocks the stop when (a) no publish came after the last task edit, or
// (b) no read-back happened in this session. Both reasons name the manifest's
// values, so the agent needs no other context.
// Who publishes (two writers on the owner's rows lose data):
// - The manifest has no "owner": as before, a linked git worktree is silent and
//   every session in any other checkout is held to the board.
// - The manifest has "owner": "session": only the session named by
//   `git config ownercode.boardOwner <session id>` (see task-page.mjs) is held to
//   the board. Any other session that changed tasks stops with one line,
//   "task-page-check: skipped, board publish left to the board owner ...", on
//   stderr: another session in the same checkout or worktree, a plain clone
//   (its own .git holds no claim), or a checkout nobody claimed yet. An owner
//   value git cannot read or that is not a session id is printed the same way.
//   The id is the hook input's session_id: it holds across a compaction; a
//   resume that starts a new id must claim again.
// It runs even when Claude Code is continuing after a stop hook blocked (any
// hook's block sets stop_hook_active). Its own loop cap: after it has blocked
// twice since the last task edit, it prints "task-page-check: skipped, blocked twice
// already for this edit" and lets the stop through.
// Input it cannot read (stdin, the transcript) prints "task-page-check: skipped, <why>"
// on stderr and lets the stop through: seen, never a silent pass.
// A Claude Code cloud session has no Artifact or ArtifactData tool: it publishes
// with mcp__claude-artifacts__publish_files / publish_version (by slug, not the
// manifest's url) and reads with mcp__claude-artifacts__db_query / db_write. A
// slug cannot be matched to the board's url, so in a cloud session the check
// prints "task-page-check: skipped, cloud session ..." and lets the stop through.
// A cloud session is CLAUDE_CODE_REMOTE=true (code.claude.com/docs/en/hooks.md:
// "true" in remote web environments, not set in the local CLI), or any
// mcp__claude-artifacts__ call in the transcript (if the variable does not reach the hook).
// Claude Code only: Codex has no stop event in this plugin's wiring.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, basename, resolve, isAbsolute } from 'node:path';
import { findBoard, repoPath, isTaskFile, artifactId, inWorktree, readInput, boardOwner, OWNER_KEY, pageOff } from './task-page.mjs';

const MARK = 'This session changed task files and the task page is not up to date';
if (pageOff()) process.exit(0); // the owner turned the task page off
const { input, error } = readInput();

const board = findBoard(input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd());
if (!board) process.exit(0);
// Visible, not blocking: a check that could not run must not look like a pass.
const skip = (why) => { process.stderr.write(`task-page-check: skipped, ${why}\n`); process.exit(0); };
if (error) skip(error);
if (board.error) { console.log(JSON.stringify({ decision: 'block', reason: `The task page manifest is broken: ${board.error}. Fix the file.` })); process.exit(0); }
const { root, config } = board;
if (!config.owner && inWorktree(root)) process.exit(0); // a helper's checkout: the primary owns the inbox and the publish
const id = artifactId(config.url);
const inbox = config.inbox;

if (!input.transcript_path) skip('no transcript_path in the hook input');
const files = [input.transcript_path];
const sub = join(dirname(input.transcript_path), basename(input.transcript_path, '.jsonl'), 'subagents');
try { if (existsSync(sub)) for (const f of readdirSync(sub, { recursive: true })) if (String(f).endsWith('.jsonl')) files.push(join(sub, String(f))); }
catch (e) { process.stderr.write(`task-page-check: could not list helper transcripts in ${sub} (${e.code || e.message}); checked the session's own calls only\n`); }

// Events from every file, each stamped with its entry's timestamp (or the last
// one seen in that file), then a stable sort: file order holds within a file.
const events = [];
files.forEach((f, fileNo) => {
  let text;
  try { text = readFileSync(f, 'utf8'); } catch (e) {
    if (fileNo === 0) skip(`cannot read the transcript ${f} (${e.code || e.message})`);
    process.stderr.write(`task-page-check: could not read helper transcript ${f} (${e.code || e.message})\n`); return;
  }
  let ts = '';
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let e; try { e = JSON.parse(line); } catch { continue; } // a half-written last line
    if (typeof e.timestamp === 'string') ts = e.timestamp;
    if (input.session_id && e.sessionId && e.sessionId !== input.session_id) continue; // only this session
    const content = Array.isArray(e.message?.content) ? e.message.content : [];
    // Our own earlier block, as Claude Code records it: a user entry whose text is
    // "Stop hook feedback:\n<reason>", and an attachment of type
    // hook_blocking_error for the Stop event. One block can write both.
    if (line.includes(MARK)) {
      if (typeof e.message?.content === 'string' && e.message.content.includes(MARK)) events.push({ ts, block: 'user' });
      else if (e.attachment?.type === 'hook_blocking_error' && e.attachment.hookEvent === 'Stop') events.push({ ts, block: 'att' });
    }
    for (const c of content) {
      if (c?.type === 'tool_use') events.push({ ts, call: { id: c.id, name: c.name, input: c.input || {} } });
      else if (c?.type === 'tool_result' && c.is_error) events.push({ ts, failed: c.tool_use_id });
    }
  }
});
events.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));

const WRITES = /\b(?:git\s+mv|git\s+rm|mv|cp|rm|tee|sed\s+-i|perl\s+-i|Set-Content|Add-Content|Out-File|Move-Item|Copy-Item|Remove-Item|Rename-Item)\b|>>?\s*["']?[^\s"']*tasks\//;
const sameDir = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
const owner = new Map(); // folder -> the board root that owns it, or ''
function inThisRepo(p) {
  const abs = isAbsolute(p) ? p : resolve(input.cwd || root, p);
  const dir = dirname(abs);
  if (!owner.has(dir)) owner.set(dir, findBoard(dir)?.root || '');
  return sameDir(owner.get(dir), root) && isTaskFile(repoPath(root, abs));
}
function isTaskEdit(name, inp) {
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(name)) {
    const p = inp.file_path || inp.notebook_path;
    return typeof p === 'string' && !!p && inThisRepo(p);
  }
  if (name === 'Bash' || name === 'PowerShell') {
    const cmd = String(inp.command || '').replace(/\\/g, '/');
    return /(?:^|[\s"'=/])tasks\/(?:archive\/)?\d{3}-/m.test(cmd) && WRITES.test(cmd);
  }
  return false;
}
// A publish names the board's url: with no url the tool makes a new page. read, open, pin, delete and asset uploads are not publishes.
const isPublish = (name, inp) => name === 'Artifact' && (!inp.action || inp.action === 'publish') && !inp.asset && !!inp.url && artifactId(inp.url) === id;
const isReadBack = (name, inp) => name === 'ArtifactData' && artifactId(inp.url) === id && inbox.includes(inp.collection);

const failed = new Set(events.filter((e) => e.failed).map((e) => e.failed));
let lastEdit = -1, lastPublish = -1, readBack = false;
events.forEach((e, i) => {
  if (!e.call || failed.has(e.call.id)) return;
  if (isTaskEdit(e.call.name, e.call.input)) lastEdit = i;
  if (isPublish(e.call.name, e.call.input)) lastPublish = i;
  if (isReadBack(e.call.name, e.call.input)) readBack = true;
});
if (lastEdit < 0) process.exit(0);
if (process.env.CLAUDE_CODE_REMOTE === 'true' || events.some((e) => e.call && String(e.call.name).startsWith('mcp__claude-artifacts__'))) {
  skip('cloud session: its Artifact tools (mcp__claude-artifacts__*) publish by slug, which this check cannot match to the board; publish and read the inbox as the tasks skill says');
}

// The board owner (manifest "owner": "session"): any other session stops with one line.
if (config.owner) {
  const me = input.session_id || '';
  const claim = `claim it from the owner session with: git config ${OWNER_KEY} <its session id>`;
  const o = boardOwner(root);
  if (o.error) skip(`cannot read the board owner (git config ${OWNER_KEY} in ${root}: ${o.error}); ${claim}`);
  if (!o.owner) skip(`board publish left to the board owner, and no session claimed the board in ${root}; ${claim}`);
  if (o.owner !== me) skip(`board publish left to the board owner, session ${o.owner} (this session: ${me || 'no session_id in the hook input'})`);
}

// Loop cap. One block can be recorded in both shapes, so count the larger shape.
const after = events.slice(lastEdit + 1).filter((e) => e.block);
const blocks = Math.max(after.filter((e) => e.block === 'user').length, after.filter((e) => e.block === 'att').length);
if (blocks >= 2) skip('blocked twice already for this edit');

const reasons = [];
if (!readBack && inbox.length) reasons.push(`Read the board's ${inbox.join(' and ')} first (ArtifactData, action "query", url ${config.url}, collection ${inbox.map((c) => `"${c}"`).join(' / ')}) and write them into the task files: oldest first, the latest row for a task wins, then set each applied row's state to "applied". See the tasks skill, mode next.`);
if (lastPublish < lastEdit) reasons.push(`Publish the board: Artifact tool, url ${config.url}, file_path ${config.page || '(the manifest names no page)'}, files ${JSON.stringify(config.files || {})}. The data was refreshed when you edited the task files.`);
if (!reasons.length) process.exit(0);
console.log(JSON.stringify({ decision: 'block', reason: `${MARK} (tasks/board/board.config.json):\n- ${reasons.join('\n- ')}` }));
