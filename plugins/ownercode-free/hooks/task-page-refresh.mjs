#!/usr/bin/env node
// PostToolUse hook (Edit|Write|MultiEdit) for Claude Code: keeps a repo's task page
// data fresh. When the edited file is tasks/NNN-*.md or tasks/archive/NNN-*.md
// (not tasks/README.md or tasks/lessons.md) in a repo that commits tasks/board/board.config.json (see task-page.mjs), the
// manifest's "sync" command runs at the repo root.
// Success is silent. Text the command writes to stderr is shown (exit 2),
// even when it exits 0. A failure prints the command's last lines on stderr and
// exits 2, so the agent sees it: a broken refresh must never look like success.
// No manifest, another file, or a file in another repo: nothing runs.
// The command comes from a repo file, so it goes through the kit's command
// guards first (guards.mjs), as the stop check's commands do.
// Claude Code only: Codex edits files with no hook event in this plugin's wiring.
import { dirname, resolve, isAbsolute } from 'node:path';
import { findBoard, repoPath, isTaskFile, readInput, pageOff } from './task-page.mjs';
import { analyze, message, ownGuards, changesLive, LIVE_REFUSAL } from './guards.mjs';
import { runShell, tail } from './shell.mjs';

if (pageOff()) process.exit(0); // the owner turned the task page off
const { input, error } = readInput();
const file = input.tool_input?.file_path || input.tool_input?.notebook_path;
// Unreadable input in a repo with a board: say so, so a refresh that did not run is seen.
if (error) {
  const b = findBoard(process.env.CLAUDE_PROJECT_DIR || process.cwd());
  if (b) { process.stderr.write(`task-page-refresh: skipped, ${error}\n`); process.exit(2); }
  process.exit(0);
}
// Cheap test first: most edits are not task files, so they cost no file search.
if (typeof file !== 'string' || !/(?:^|[\\/])tasks[\\/](?:archive[\\/])?\d{3}-[^\\/]+\.md$/i.test(file)) process.exit(0);

// The edited file's own repo first (a nested worktree is its own repo), then the
// session's folder, then the project folder.
const abs = isAbsolute(file) ? file : resolve(input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd(), file);
const board = findBoard(dirname(abs)) || findBoard(input.cwd || process.cwd()) || (process.env.CLAUDE_PROJECT_DIR ? findBoard(process.env.CLAUDE_PROJECT_DIR) : null);
if (!board) process.exit(0);
const fail = (text) => { process.stderr.write(`Task page not refreshed: ${text}\n`); process.exit(2); };
if (board.error) fail(board.error);
if (!isTaskFile(repoPath(board.root, abs))) process.exit(0);
const cmd = board.config.sync;
if (!cmd) process.exit(0); // a board with no sync command keeps its data some other way

const guard = process.env.OWNERCODE_GUARDS === 'off' || ownGuards(board.root) ? null : analyze(cmd, board.root);
if (guard) fail(`\`${cmd}\` not run: ${message(guard).split('\n')[0]}`);
if (changesLive(cmd, board.root)) fail(`\`${cmd}\` not run: ${LIVE_REFUSAL}`); // it runs on every task edit, unwatched
const r = runShell(cmd, board.root, 100_000);
// The contract: the sync command's stdout is its summary (hidden); its stderr is
// what a session must see, so stderr text is shown even when the command passed.
if (r.status === 0) {
  const warn = (r.stderr || '').trim();
  if (!warn) process.exit(0);
  process.stderr.write(`Task page refreshed, with warnings from \`${cmd}\`:\n${warn.split(/\r?\n/).slice(-20).join('\n')}\n`);
  process.exit(2);
}
fail(`\`${cmd}\` -> ${r.error ? r.error.code || r.error.message : `exit ${r.status}`}\n${tail(r)}\nFix the cause and run it again before you publish the board.`);
