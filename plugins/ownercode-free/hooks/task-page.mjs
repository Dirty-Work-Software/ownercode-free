// The repo task page, shared by task-page-refresh.mjs and task-page-check.mjs.
// A repo has a board when it commits tasks/board/board.config.json:
//   { "url": "https://claude.ai/artifact/<id>", "page": "tasks/board/board.html",
//     "sync": "node scripts/task-board.mjs", "files": { "board.json": "tasks/board/board.json" },
//     "inbox": ["requests", "answers"], "owner": "session" }
// "owner" is optional: "session" means one claimed session owns the board (see boardOwner).
// It is looked for from the project folder up to the repo root (the first
// folder that holds .git), never above it. No manifest: both hooks do nothing.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve, relative, isAbsolute } from 'node:path';
import { spawnSync } from 'node:child_process';

export const MANIFEST = 'tasks/board/board.config.json';

// The plugin setting "Show my tasks on a web page" (userConfig task_page). Claude Code gives a
// plugin's settings to its hooks as CLAUDE_PLUGIN_OPTION_<KEY>. Only an explicit off turns the page off.
export const pageOff = (env = process.env) => /^(false|0|off|no)$/i.test(String(env.CLAUDE_PLUGIN_OPTION_TASK_PAGE ?? env.CLAUDE_PLUGIN_OPTION_task_page ?? '').trim());

// The hook's stdin JSON. A leading BOM (PowerShell pipes one) is dropped. A
// parse failure is returned, not swallowed: a hook that could not read its
// input must say so, never look like "the board is fine".
export function readInput() {
  let text = '';
  try { text = readFileSync(0, 'utf8').replace(/^\uFEFF/, ''); } catch (e) { return { input: {}, error: `cannot read stdin (${e.code || e.message})` }; }
  if (!text.trim()) return { input: {}, error: 'stdin is empty' };
  try { return { input: JSON.parse(text) }; } catch (e) { return { input: {}, error: `stdin is not JSON (${e.message})` }; }
}

// { root, config } or null. A manifest that is not valid JSON or has no url
// is reported as { root, error }, so a broken board never looks like no board.
export function findBoard(start) {
  let dir = resolve(start || '.');
  for (;;) {
    const file = join(dir, MANIFEST);
    if (existsSync(file)) {
      try {
        const config = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
        if (typeof config.url !== 'string' || !config.url) throw new Error('no "url"');
        const c = { page: '', sync: '', files: {}, inbox: [], ...config };
        if (typeof c.page !== 'string' || typeof c.sync !== 'string') throw new Error('"page" and "sync" must be text');
        if (!c.files || typeof c.files !== 'object' || Array.isArray(c.files)) throw new Error('"files" must be an object');
        if (!Array.isArray(c.inbox) || c.inbox.some((x) => typeof x !== 'string')) throw new Error('"inbox" must be a list of collection names');
        if (c.owner !== undefined && c.owner !== 'session') throw new Error('"owner" must be "session" or left out');
        return { root: dir, config: c };
      } catch (e) { return { root: dir, error: `${MANIFEST}: ${e.message}` }; }
    }
    if (existsSync(join(dir, '.git'))) return null; // the repo root: stop here
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

// A path as the repo sees it ("tasks/001-CODE-x.md"), or null when it lies outside the repo.
export function repoPath(root, p) {
  if (typeof p !== 'string' || !p) return null;
  const rel = (isAbsolute(p) ? relative(root, p) : p).replace(/\\/g, '/').replace(/^\.\//, '');
  return rel.startsWith('../') || isAbsolute(rel) || /^[a-zA-Z]:/.test(rel) ? null : rel;
}

// A task file is tasks/NNN-KIND-slug.md, live or archived. README.md and lessons.md are not tasks.
export const isTaskFile = (rel) => !!rel && /^tasks\/(?:archive\/)?\d{3}-[^/]+\.md$/i.test(rel);

// The artifact id, so claude.ai/artifact/<id> and a trailing slash compare equal.
export const artifactId = (url) => (typeof url === 'string' ? url.trim().replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop() : '');

// The board owner: the one session that reads the inbox and publishes, named by
// `git config ownercode.boardOwner <session id>` in the checkout. Git keeps it in
// .git/config (never tracked; linked worktrees share it; a clone has its own).
// { owner } ('' when unset) or { error }: an unreadable value is never "no owner".
export const OWNER_KEY = 'ownercode.boardOwner';
export function boardOwner(root) {
  const r = spawnSync('git', ['config', '--local', '--get', OWNER_KEY], { cwd: root, encoding: 'utf8', windowsHide: true });
  if (r.error) return { error: `git could not run (${r.error.code || r.error.message})` };
  if (r.status === 1) return { owner: '' };
  if (r.status !== 0) return { error: `git config exit ${r.status}: ${(r.stderr || '').trim().split(/\r?\n/)[0]}` };
  const owner = r.stdout.trim();
  return /^[\w-]+$/.test(owner) ? { owner } : { error: `"${owner}" is not a session id` };
}

// True in a linked worktree (its git dir is not the common git dir).
export function inWorktree(root) {
  const r = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'], { cwd: root, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) return false;
  const [gitDir, common] = r.stdout.trim().split(/\r?\n/).map((p) => resolve(p).toLowerCase());
  return !!gitDir && !!common && gitDir !== common;
}
