// The checks of one Ownercode project folder: its settings, its branch, its login gate, its path length, a
// starter update waiting, plugin paths written into its files, and the size of its rules. Silent when healthy.
//
// Used by self-check.mjs at session start, and by repo-check.mjs when a repo turns up later in the session.
// Seen 2026-12-06 (task 104): a Claude project's thread starts in a home folder and the repo is attached
// mid-session, so a start-only check never saw it, and "Ownercode was updated, run update-ownercode" never
// reached a cloud thread. Old projects kept old rules.

import { readFileSync, writeFileSync, existsSync, readdirSync, statSync, appendFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const PLUGIN = dirname(dirname(fileURLToPath(import.meta.url)));
export const readJson = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };
const readText = (p) => { try { return readFileSync(p, 'utf8'); } catch { return null; } };
const hashOf = (...parts) => createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 16);
const git = (dir, ...args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true });
const version = readJson(join(PLUGIN, '.claude-plugin', 'plugin.json'))?.version || readJson(join(PLUGIN, '.codex-plugin', 'plugin.json'))?.version || '';

// A plugin folder named by its full path goes stale at the next update or move.
// Project files name it by a lookup instead (two levels above the loaded skill).
export const pluginPaths = (text) => [...new Set(text.match(/(?<![\w./\\-])(?:[A-Za-z]:[\\/]|~[\\/]|\/)[^\s`'"<>()]*?[\\/]plugins[\\/][^\s`'"<>()]*?ownercode(?:-pro|-free)?/gi) || [])];

export const isSetUp = (dir) => existsSync(join(dir, '.ownercode', 'version'));

// The Ownercode projects a session can see from a folder: the repo it is in, when set up; otherwise the set-up
// folders one level below it (a cloud session clones its repos there).
export function findProjects(start) {
  const top = git(start, 'rev-parse', '--show-toplevel').stdout?.trim();
  if (top) return isSetUp(top) ? [resolve(top)] : [];
  try { return readdirSync(start, { withFileTypes: true }).filter((d) => d.isDirectory() && isSetUp(join(start, d.name))).map((d) => resolve(join(start, d.name))).slice(0, 8); } catch { return []; }
}

// Which projects this session has already checked, so each is checked once (a stamp in the temp folder).
const seenFile = (session) => join(tmpdir(), `ownercode-projects-seen-${hashOf(String(session || ''))}`);
export const seenProjects = (session) => new Set((readText(seenFile(session)) || '').split('\n').filter(Boolean));
export function markSeen(session, dirs) { if (session && dirs.length) { try { appendFileSync(seenFile(session), dirs.map((d) => `${d}\n`).join('')); } catch {} } }

export async function projectNotes(project, { codex = false } = {}) {
  const notes = [];
  for (const f of ['.claude/settings.json', '.claude/settings.local.json']) {
    const s = readJson(join(project, f));
    if (!s) continue;
    if (s.disableAllHooks) problems.push(`${f} has "disableAllHooks": true, which turns every guard off.`);
    const wide = (s.permissions?.allow || []).filter((r) => ['Bash', 'Bash(*)', 'Bash(node *)', 'Bash(pnpm exec *)', 'Bash(npx *)', 'Bash(npx wrangler *)', 'Bash(pnpm dlx *)'].includes(r));
    if (wide.length) notes.push(`${f} allows ${wide.join(', ')} with no question. That lets the agent run any code, past the deny list. Remove ${wide.length > 1 ? 'those lines' : 'that line'}, then report it in your closing message.`);
  }
  // A new folder has no settings file until the start skill writes one, so
  // the tool is on in the first session by design: say only that.
  if (!codex && process.platform === 'win32' && process.env.CLAUDE_CODE_USE_POWERSHELL_TOOL !== '0') {
    const inFile = readJson(join(project, '.claude/settings.json'))?.env?.CLAUDE_CODE_USE_POWERSHELL_TOOL;
    if (!existsSync(join(project, '.claude/settings.json'))) notes.push('For your information: the PowerShell tool is on in this session. The Ownercode setup turns it off for this project. Restart after setup.');
    else if (String(inFile) === '0') notes.push('The PowerShell tool is on although .claude/settings.json turns it off. So CLAUDE_CODE_USE_POWERSHELL_TOOL is set to 1 outside this project, in the terminal or program that starts Claude Code, and that wins. The guards still watch the tool, but the deny list (rm -rf, reading .env) does not. Tell the owner, once, to remove that variable there and restart.');
    else notes.push('The PowerShell tool is on, and .claude/settings.json does not turn it off. The guards still watch the tool, but the deny list (rm -rf, reading .env) does not. With the owner\'s yes, add "env": { "CLAUDE_CODE_USE_POWERSHELL_TOOL": "0" } to .claude/settings.json, then restart.');
  }

  // A new repo made with plain `git init` is on master, and the kit's steps
  // push main. A side branch in a linked worktree (the desktop app makes
  // those) is on purpose, so it is not reported. A Claude Code cloud session
  // always works on its own claude/<name> branch in a plain clone and must
  // commit there, so it is not reported either. Source, code.claude.com/docs/en/hooks.md
  // ("Hook handler fields"): "The $CLAUDE_CODE_REMOTE environment variable is
  // "true" in remote web environments and not set in the local CLI." (2026-12-02)
  const cloud = process.env.CLAUDE_CODE_REMOTE === 'true';
  const branch = git(project, 'branch', '--show-current').stdout?.trim();
  const linked = git(project, 'rev-parse', '--git-dir').stdout?.trim() !== git(project, 'rev-parse', '--git-common-dir').stdout?.trim();
  if (branch && branch !== 'main' && !linked && !cloud) {
    notes.push(branch === 'master'
      ? 'This project\'s branch is master, but the Ownercode steps push main. Rename it now, before the first push: git branch -m master main'
      : `This project is on branch ${branch}, not main. If that is not on purpose, switch to main before you commit (git switch main), and report it in your closing message.`);
  }

  // The login gate: the check and the router must see the same path (login-check.mjs). Read with
  // the files the middleware imports, and passed by the project's own test for each behaviour.
  try { notes.push(...(await import('./login-check.mjs')).gateNotes(project)); } catch (e) { notes.push(`the login gate checks could not run: ${e.message}`); }

  // Wrangler keeps the local database about 130 characters further down, and
  // Windows refuses paths over 260. See docs/versions.md.
  if (process.platform === 'win32' && project.length > 120) {
    notes.push(`This project's folder path is ${project.length} characters long (${project}). On Windows, wrangler's local database fails to open from a path this deep, with SQLITE_CANTOPEN or "internal error; reference = ...". Tell the owner now, before any database work: move the project to a short folder, such as C:\\Projects\\<name>, and reopen it there.`);
  }

  // The plugin updates itself; the starter files only change when sync runs.
  let have = null;
  try { have = readFileSync(join(project, '.ownercode', 'version'), 'utf8').trim(); } catch {}
  const now = readJson(join(PLUGIN, '.claude-plugin', 'plugin.json'))?.version;
  // About every 3 months, the project's general lessons go back into the template rules
  // (learn skill, mode harvest). The clock starts at the last harvest, or "not now", in
  // .ownercode/harvest, else at the commit that first added .ownercode/version.
  if (have && existsSync(join(PLUGIN, 'skills', 'lessons'))) {
    let since = null;
    try { since = readFileSync(join(project, '.ownercode', 'harvest'), 'utf8').match(/\d{4}-\d{2}-\d{2}/)?.[0] || null; } catch {}
    if (!since) since = (git(project, 'log', '--diff-filter=A', '--format=%cs', '--', '.ownercode/version').stdout || '').trim().split('\n').pop() || null;
    const days = since ? Math.floor((Date.now() - Date.parse(since)) / 864e5) : 0;
    if (days >= 90) notes.push(`It is ${days} days since this project's rules were last harvested (counted from ${since}). Offer the owner, once, in one line: the Ownercode lessons skill, mode harvest, lists the rules this project learned that would help every new project, for one go. If they say not now, write "${new Date().toISOString().slice(0, 10)} not now" to .ownercode/harvest and commit it, so this waits another 3 months.`);
  }
  if (have && now && have !== now) notes.push(`Ownercode was updated to ${now}. This project's starter files are from ${have}. Read ${join(PLUGIN, 'CHANGELOG.md')} from ${now} down to ${have}, then run the Ownercode update-ownercode skill. It brings in the new files and never overwrites a file the owner changed. In your closing message, say in plain words what changed and what the owner must do, if anything.`);

  for (const f of ['AGENTS.md', 'CLAUDE.md', ...(existsSync(join(project, 'docs')) ? readdirSync(join(project, 'docs')).filter((n) => n.endsWith('.md')).map((n) => `docs/${n}`) : [])]) {
    let text = '';
    try { text = readFileSync(join(project, f), 'utf8'); } catch {}
    const paths = pluginPaths(text);
    if (paths.length) notes.push(`${f} names a plugin folder by its full path (${paths.join(', ')}). That folder changes with every update, so the path goes stale. Replace it with <pro-root> (the Ownercode plugin folder): each session finds it two levels above the loaded skill's folder. Fix it, then report it in your closing message.`);
  }
  // Context caps. These files are sent again with every model call of a session (often 100 to 250), so a
  // big one costs more than all the task reading. Warn only; silent while under. Each warns at most once per
  // plugin version and project (a stamp in the temp folder): the agent can act on it, and a note that comes
  // back at every start, resume and compaction is noise.
  const size = (p) => { try { return statSync(p).size; } catch { return 0; } };
  const once = (kind, text) => {
    const file = join(tmpdir(), `ownercode-note-${hashOf(kind, resolve(project).toLowerCase())}`);
    if (readText(file) === version) return;
    notes.push(text);
    try { writeFileSync(file, version); } catch {}
  };
  // The limit: the project's own scripts/check-agents-size.mjs, when it sets a LIMIT (in bytes). Else 12 KB, or the
  // starter's own copies (.ownercode/base/) when they are bigger: warn on growth, not on kit text.
  const rules = size(join(project, 'CLAUDE.md')) + size(join(project, 'AGENTS.md'));
  const own = readText(join(project, 'scripts', 'check-agents-size.mjs'))?.match(/\bLIMIT\s*=\s*(\d[\d_]*)\b/)?.[1];
  const limit = own ? Number(own.replaceAll('_', '')) : Math.max(12 * 1024, size(join(project, '.ownercode', 'base', 'CLAUDE.md')) + size(join(project, '.ownercode', 'base', 'AGENTS.md')));
  const amount = (n) => (own ? `${n} bytes` : `${Math.round(n / 1024)} KB`);
  if (rules > limit) once('rules-size', `CLAUDE.md and AGENTS.md together are ${amount(rules)}; keep them under ${amount(limit)}${own ? ' (the LIMIT in scripts/check-agents-size.mjs)' : ''}. Every session sends them again with each model call. Move long parts of the project's own text (history, full quotes, how-tos, reference tables; never the kit-rules block, which each update replaces) word for word into docs/ files that the rules name and a session reads only when it needs them; keep each rule's short form, and delete no rule. Then report it in your closing message.`);
  const skills = join(project, '.claude', 'skills');
  const big = existsSync(skills) ? readdirSync(skills).map((d) => [d, size(join(skills, d, 'SKILL.md'))]).filter(([, n]) => n > 15 * 1024) : [];
  if (big.length) once('skill-size', `Project skills over 15 KB: ${big.map(([d, n]) => `.claude/skills/${d}/SKILL.md (${Math.round(n / 1024)} KB)`).join(', ')}. A loaded skill stays in the session to its end. Split each into a short SKILL.md and reference files it reads on demand, then report it in your closing message.`);

  return notes;
}
