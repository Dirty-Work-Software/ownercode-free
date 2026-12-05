#!/usr/bin/env node
// Session start for Ownercode, in both tools. Checks that the safety guards
// still fire, and says a few things the owner needs to know. Silent when
// everything is healthy.
//
//   node self-check.mjs           Claude Code SessionStart hook (hooks.json)
//   node self-check.mjs --codex   Codex SessionStart hook (codex-hooks.json)
//   node self-check.mjs --check   by hand: the plugin checks only, exit 1 on a problem
//
// A guard that stopped working looks exactly like a guard that was never
// needed: both are silent. So this runs each tool's real hook command from its
// wiring file at every start, because a guard nothing calls is a file, not a
// guard, and the whole attack list against the guards once per plugin version
// and guard text (and always by hand).
//
// It reports to Claude (additionalContext) and to the owner (systemMessage),
// with exit 0. A hook that exits 1 with stderr shows the owner one easy line
// and shows the agent nothing.
//
// One thing is said at every start, to the agent only: the standing note (4c).
// A healthy plugin that says nothing leaves a session that starts outside a
// set-up project (a new folder, a Claude project's cloud session) with no word
// that Ownercode is there to use.
//
// It also leaves a heartbeat named by the session id in the temp folder. The
// project's own hook (.ownercode/check-guards.mjs) looks for it: no heartbeat
// means this plugin's hooks never ran, so the guards are off. It holds this
// plugin's folder: if an update removes that folder mid-session, the project
// hook stops each command until a restart.

import { readFileSync, writeFileSync, existsSync, readdirSync, unlinkSync, statSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const HOOKS = dirname(fileURLToPath(import.meta.url));
const PLUGIN = dirname(HOOKS);
const codex = process.argv.includes('--codex');
const byHand = process.argv.includes('--check');

let input = {};
if (!byHand && !process.stdin.isTTY) { try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch {} }
if (input.session_id) { try { writeFileSync(join(tmpdir(), `ownercode-guards-${input.session_id}`), PLUGIN); } catch {} }

// OWNERCODE_GUARDS=off turns the guards and this check off for a whole computer that runs another
// guard. It is set outside the project. Set in a project's own settings it is a hole, and nothing
// else would say so. By hand (--check) the switch is ignored: the guards are always proved.
if (!byHand && process.env.OWNERCODE_GUARDS === 'off') {
  const project = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const inProject = ['.claude/settings.json', '.claude/settings.local.json'].filter((f) => { try { return 'OWNERCODE_GUARDS' in (JSON.parse(readFileSync(join(project, f), 'utf8')).env || {}); } catch { return false; } });
  const text = inProject.length ? `OWNERCODE SAFETY GUARDS ARE OFF: ${inProject.join(' and ')} sets OWNERCODE_GUARDS=off for this project. Tell the owner this first, in plain words, before any other work. Unless the owner put it there, remove that line and restart.` : '';
  if (codex) console.log(text || 'Ownercode safety guards: off (OWNERCODE_GUARDS=off is set on this computer).');
  else if (text) console.log(JSON.stringify({ systemMessage: `Ownercode: ${text}`, hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } }));
  process.exit(0);
}

// A repo that runs its own guards: a committed .ownercode/own-guards (see ownGuards in guards.mjs).
// After the check above, so a project settings file that sets the switch is still named.
// A guards file that is broken or gone mid-update must not crash this: the checks below report it.
if (!byHand) {
  let own = null;
  try { own = (await import('./guards.mjs')).ownGuards(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd()); } catch {}
  if (own) {
    if (codex) console.log(`Ownercode safety guards: off for this repo, which runs its own (.ownercode/own-guards: ${own}).`);
    process.exit(0);
  }
}

const problems = []; // the guards are not protecting this session
const notes = [];    // true, and the owner should hear it
let standing = '';   // said to the agent at every start (4c); the owner does not see it

const readJson = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };
const matches = (matcher, tool) => !matcher || matcher === '*' || new RegExp(`^(?:${matcher})$`).test(tool);
const findHook = (wiring, event, file) => (wiring?.hooks?.[event] || []).flatMap((g) => (g.hooks || []).map((h) => ({ ...h, matcher: g.matcher })))
  .find((h) => typeof h.command === 'string' && h.command.includes(`hooks/${file}`));

// Claude Code updates one installed copy of a plugin at a time (the most specific
// scope for this project), so a user copy and a project copy can drift apart, and
// only one of them loads. Each line names a plugin whose copies here disagree.
function copiesDisagree(file, project) {
  const norm = (p) => resolve(p).replaceAll('\\', '/').toLowerCase();
  const out = [];
  for (const [id, list] of Object.entries(readJson(file)?.plugins || {})) {
    if (!/^ownercode(-pro|-free)?@/.test(id) || !Array.isArray(list)) continue;
    const here = list.filter((c) => ['user', 'managed'].includes(c.scope) || (c.projectPath && norm(c.projectPath) === norm(project)));
    if (new Set(here.map((c) => c.version)).size > 1) out.push(`${id}: ${here.map((c) => `${c.scope} ${c.version}`).join(', ')}. Tell the owner, and give them these lines for a terminal in this project folder, then a restart: ${here.map((c) => `claude plugin update ${id} --scope ${c.scope}`).join(' ; ')}`);
  }
  return out;
}
// Free and Pro are one plugin, ownercode (2026-12-02). Pro was ownercode-pro before; an owner who added the new
// link but kept the old marketplace has two copies, and when both load every guard runs twice.
function oldName(file) {
  const ids = Object.keys(readJson(file)?.plugins || {});
  return ids.some((id) => id.startsWith('ownercode@')) ? ids.filter((id) => /^ownercode-(pro|free)@/.test(id)) : [];
}
// A plugin folder named by its full path goes stale at the next update or move.
// Project files name it by a lookup instead (two levels above the loaded skill).
const pluginPaths = (text) => [...new Set(text.match(/(?<![\w./\\-])(?:[A-Za-z]:[\\/]|~[\\/]|\/)[^\s`'"<>()]*?[\\/]plugins[\\/][^\s`'"<>()]*?ownercode(?:-pro|-free)?/gi) || [])];

// 1. The wiring. Claude Code reads hooks/hooks.json; Codex reads the file its
// manifest names. Each must call the guards, for every shell tool it has.
const claude = readJson(join(HOOKS, 'hooks.json'));
const codexWiring = readJson(join(HOOKS, 'codex-hooks.json'));
const claudePre = findHook(claude, 'PreToolUse', 'guards.mjs');
const codexPre = findHook(codexWiring, 'PreToolUse', 'guards.mjs');
if (!claudePre) problems.push('hooks/hooks.json does not run guards.mjs before tool calls, so Claude Code has no guards.');
else {
  for (const tool of ['Bash', 'PowerShell']) if (!matches(claudePre.matcher, tool)) problems.push(`hooks/hooks.json: the guards do not watch the ${tool} tool (matcher "${claudePre.matcher}"). Use "Bash|PowerShell".`);
  if (claudePre.if) problems.push(`hooks/hooks.json: the guards have an "if" filter (${claudePre.if}), which skips wrapped commands such as bash -c "git ...". Remove it.`);
}
if (!findHook(claude, 'SessionStart', 'self-check.mjs')) problems.push('hooks/hooks.json does not run self-check.mjs at session start, so nobody hears when the guards break.');
if (readJson(join(PLUGIN, '.codex-plugin', 'plugin.json'))?.hooks !== './hooks/codex-hooks.json') problems.push('.codex-plugin/plugin.json does not point at ./hooks/codex-hooks.json, so Codex loads no guards.');
if (!codexPre || !/--codex/.test(codexPre.command)) problems.push('hooks/codex-hooks.json does not run guards.mjs --codex before tool calls, so Codex has no guards.');
else if (!matches(codexPre.matcher, 'Bash')) problems.push(`hooks/codex-hooks.json: the guards do not watch Codex's shell tool (matcher "${codexPre.matcher}"). Use "Bash".`);
if (!findHook(codexWiring, 'SessionStart', 'self-check.mjs')) problems.push('hooks/codex-hooks.json does not run self-check.mjs at session start.');

// 2. Each tool's real hook command, run the way the tool runs it, must block.
const probe = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git commit --allow-empty --no-verify -m test' }, cwd: tmpdir() });
function runWired(hook, input = probe) {
  const command = hook.command.replaceAll('${CLAUDE_PLUGIN_ROOT}', PLUGIN).replaceAll('$CLAUDE_PLUGIN_ROOT', PLUGIN);
  return spawnSync(command, { shell: true, input, encoding: 'utf8', windowsHide: true, env: { ...process.env, CLAUDE_PLUGIN_ROOT: PLUGIN, PLUGIN_ROOT: PLUGIN, OWNERCODE_GUARDS: '' } }); // the probe proves the real guard, switch or no switch
}
if (claudePre) {
  const r = runWired(claudePre);
  if (r.status !== 2 || !/^BLOCK:/m.test(r.stderr)) problems.push(`Claude Code's guard command let git commit --no-verify through (exit ${r.status}${r.stderr ? `: ${r.stderr.trim().split('\n')[0]}` : ''}).`);
}
if (codexPre) {
  const r = runWired(codexPre);
  if (!/"permissionDecision":"deny"/.test(r.stdout)) problems.push(`Codex's guard command let git commit --no-verify through (exit ${r.status}${r.stderr ? `: ${r.stderr.trim().split('\n')[0]}` : ''}).`);
}

// 3. The attack list, in throwaway repos. A wrong allow is a hole; a wrong
// block is a guard that will get switched off. It takes seconds and only the
// plugin's own files decide it, so a session start runs it once per plugin
// version and guard text (a stamp in the temp folder), not at every start,
// resume and compaction. The wired command in 2 still runs every time. By hand
// (--check) it always runs.
const version = readJson(join(PLUGIN, '.claude-plugin', 'plugin.json'))?.version || readJson(join(PLUGIN, '.codex-plugin', 'plugin.json'))?.version || '';
const hashOf = (...parts) => createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 16);
const readText = (p) => { try { return readFileSync(p, 'utf8'); } catch { return null; } };
const guardText = ['guards.mjs', 'guards.test.mjs', 'login-check.mjs'].map((f) => readText(join(HOOKS, f)));
const stamp = join(tmpdir(), `ownercode-selftest-${hashOf(PLUGIN)}`);
const passed = `${version} ${hashOf(...guardText.map(String))}`;
if (byHand || guardText.includes(null) || readText(stamp) !== passed) {
  try {
    const { runCases } = await import('./guards.test.mjs');
    const bad = runCases().filter((r) => r.verdict !== 'ok');
    for (const r of bad.slice(0, 8)) problems.push(`guard ${r.verdict === 'HOLE' ? 'hole' : r.verdict.toLowerCase()}: "${r.command.replace(/\n/g, ' ')}" gave ${r.got}, expected ${r.expect}.`);
    if (bad.length > 8) problems.push(`and ${bad.length - 8} more guard cases wrong.`);
    if (!bad.length && !byHand && !guardText.includes(null)) { try { writeFileSync(stamp, passed); } catch {} }
  } catch (e) {
    problems.push(`the guards could not be tested: ${e.message}`);
  }
}

// The two checks above, proved on made-up input, when run by hand.
if (byHand) {
  const t = join(tmpdir(), `ownercode-copies-${process.pid}.json`);
  writeFileSync(t, JSON.stringify({ plugins: { 'ownercode@ownercode': [{ scope: 'user', version: '1.0.2' }, { scope: 'project', projectPath: '/p/A', version: '1.0.3' }, { scope: 'project', projectPath: '/p/B', version: '1.0.2' }], 'other@x': [{ scope: 'user', version: '1' }, { scope: 'project', projectPath: '/p/A', version: '2' }] } }));
  if (copiesDisagree(t, '/p/a').length !== 1 || copiesDisagree(t, '/p/b').length) problems.push('self-check: the installed-copies check gives a wrong answer.');
  writeFileSync(t, JSON.stringify({ plugins: { 'ownercode@ownercode': [{ scope: 'user', version: '1.0.0' }], 'ownercode-pro@ownercode-pro': [{ scope: 'user', version: '0.23.0' }] } }));
  if (oldName(t).join() !== 'ownercode-pro@ownercode-pro') problems.push('self-check: the old-name check gives a wrong answer.');
  try { unlinkSync(t); } catch {}
  if (pluginPaths('C:\\Scratch\\kit-pro\\plugins\\ownercode-pro and `~/.claude/plugins/cache/ownercode/ownercode/1.0.3` but not free/plugins/ownercode or <pro-root>/skills').length !== 2) problems.push('self-check: the plugin-path check gives a wrong answer.');
}

// Everything above lives in the plugin's own files, which an update replaces.
const pluginFix = problems.length ? 'These are in the Ownercode plugin\'s own files, so do not edit them. Update the plugin, then restart. Use the marketplace where you installed Ownercode. Claude Code: update that marketplace and its Ownercode plugin. Codex: upgrade that marketplace. If it stays broken, reinstall the plugin.' : '';

// 4. The project this session runs in. Not when run by hand from the kit repo.
const git = (dir, ...args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true });
if (!byHand) {
  const start = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const top = git(start, 'rev-parse', '--show-toplevel').stdout?.trim();
  const project = top || start;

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

  if (!codex) {
    const installed = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'plugins', 'installed_plugins.json');
    for (const d of copiesDisagree(installed, project)) notes.push(`Two installed copies of an Ownercode plugin disagree, and only one loads. ${d}`);
    for (const id of oldName(installed)) notes.push(`The old Ownercode plugin ${id} is still installed beside ownercode@ownercode. With both, every guard runs twice. Tell the owner, and give them this line for a terminal, then a restart: claude plugin marketplace remove ${id.split('@')[1]} (in the Claude app: Plugins, the ${id.split('@')[1]} marketplace, Remove).`);
  }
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
  if (rules > limit) once('rules-size', `CLAUDE.md and AGENTS.md together are ${amount(rules)}; keep them under ${amount(limit)}${own ? ' (the LIMIT in scripts/check-agents-size.mjs)' : ''}. Every session sends them again with each model call. Move long parts (history, full quotes, how-tos, reference tables) word for word into docs/ files that the rules name and a session reads only when it needs them; keep each rule's short form, and delete no rule. Then report it in your closing message.`);
  const skills = join(project, '.claude', 'skills');
  const big = existsSync(skills) ? readdirSync(skills).map((d) => [d, size(join(skills, d, 'SKILL.md'))]).filter(([, n]) => n > 15 * 1024) : [];
  if (big.length) once('skill-size', `Project skills over 15 KB: ${big.map(([d, n]) => `.claude/skills/${d}/SKILL.md (${Math.round(n / 1024)} KB)`).join(', ')}. A loaded skill stays in the session to its end. Split each into a short SKILL.md and reference files it reads on demand, then report it in your closing message.`);

  // 4c. The standing note. Seen 2026-12-03 (task 094): a Claude project's sessions start in a home folder, not in
  // the repo, so the repo's AGENTS.md is not loaded, and a healthy plugin said nothing. The session never used
  // Ownercode, called work "ready for review" with no link, and did not know the owner's review choice. The note
  // points at the rules and the settings; it repeats neither (the owner, 2026-12-03: a fixed text cannot know a
  // setting, and a second copy of a rule goes stale). Each sentence names a skill only when this pack has it.
  const has = (skill) => existsSync(join(PLUGIN, 'skills', skill, 'SKILL.md'));
  const setUp = (dir) => existsSync(join(dir, '.ownercode', 'version'));
  if (setUp(project)) {
    standing = `Ownercode is on in this project. Its rules are in AGENTS.md at the project root (CLAUDE.md points to it): follow them.${has('ship') ? ' Finished work goes out with the ship skill.' : ''}`;
  } else {
    // Not in a repo: the projects may sit one folder down (a cloud session clones them there).
    let below = [];
    if (!top) { try { below = readdirSync(start, { withFileTypes: true }).filter((d) => d.isDirectory() && setUp(join(start, d.name))).map((d) => d.name).slice(0, 8); } catch {} }
    const guide = join(PLUGIN, 'skills', 'start', 'reference', 'claude-projects.md');
    standing = [
      'Ownercode is installed and on in this session. Use its skills for the work; each one loads when the work matches it.',
      below.length ? `Ownercode projects in this folder: ${below.join(', ')}.` : '',
      'An Ownercode project keeps its rules in AGENTS.md at the root of its repo, and a file .ownercode/version marks one. Read that AGENTS.md before any work in the repo, and follow it.',
      'In a repo that has no .ownercode/version, tell the owner so in one line and offer the start skill: it writes the rules, the task list and the safety settings, and overwrites nothing.',
      has('settings') ? 'The owner\'s choices (see each change live after it ships, or in a preview first) are read with the settings skill, never guessed. When a choice is not made yet, that skill asks once and saves it.' : '',
      has('ship') ? 'Finished work goes out with the ship skill, which ends with the link and what to try there. Do not tell the owner work is ready to look at before they have that link.' : '',
      cloud && existsSync(guide) ? `This is a cloud session. Before the first work, read ${guide}: it says where the repo, the settings and the owner's standing instructions are in a Claude project.` : '',
    ].filter(Boolean).join(' ');
  }
}

// 4b. The suggestion buttons' silent failures (hooks/suggest/register.ts counts them in the plugin's data folder):
// failed suggestion calls and saved chats it could not read. Said once each time the count grows; nothing at zero.
try {
  const data = process.env.CLAUDE_PLUGIN_DATA;
  const f = data ? JSON.parse(readFileSync(join(data, 'suggest', 'failures.json'), 'utf8')) : null;
  const total = f ? (Number(f.failedCalls) || 0) + (Number(f.unreadable) || 0) : 0;
  const stamp = join(tmpdir(), `ownercode-suggest-failures-${hashOf('suggest', String(data).toLowerCase())}`);
  const seen = Number(readText(stamp)) || 0;
  // The unreadable part is the latest scan's count: it can drop, so keep the stamp at the current total.
  if (total !== seen) writeFileSync(stamp, String(total));
  if (total > seen) {
    notes.push(`The suggestion buttons (the plugin setting "suggestions") have ${Number(f.failedCalls) || 0} failed suggestion call(s) and ${Number(f.unreadable) || 0} unreadable saved chat(s) since ${String(f.since).slice(0, 10)}; the last: ${String(f.last).slice(0, 200)}. The answer buttons still show; skill buttons may be missing. Mention it to the owner in one line only if the owner asks about the buttons.`);
  }
} catch {}

// 5. Report.
// A tool installs a plugin update by swapping the version folder, and Codex
// can do it at session start while this check runs from the old folder (seen
// in a 2026-09-24 trial). Then every check fails at once. That is an update,
// not a break, but this session's hooks may still point at the removed folder.
const swapped = problems.length && !['.codex-plugin', '.claude-plugin'].some((d) => existsSync(join(PLUGIN, d, 'plugin.json')));
const lines = [];
if (swapped) {
  let other = [];
  try { other = readdirSync(dirname(PLUGIN)).filter((v) => v !== basename(PLUGIN)); } catch {}
  lines.push(`OWNERCODE SAFETY GUARDS ARE OFF UNTIL A RESTART: Ownercode updated itself${other.length ? ` (to ${other.join(', ')})` : ''} while this session started, and removed the copy this session's guards run from (${PLUGIN}). This happens once after an update; nothing is broken. Tell the owner this first, in plain words, before any other work: close this session and start a new one. If this message comes back after the restart, the guards are really broken: update or reinstall the Ownercode plugin.`);
} else if (problems.length) {
  lines.push(`OWNERCODE SAFETY GUARDS ARE OFF OR BROKEN: ${problems.length} problem(s). Tell the owner this first, in plain words, before any other work, and help fix it.`);
  for (const p of problems) lines.push(`- ${p}`);
  if (pluginFix) lines.push(pluginFix);
}
if (notes.length) {
  if (problems.length) lines.push('Also:');
  for (const n of notes) lines.push(`- ${n}`);
}

if (byHand) {
  if (lines.length) console.log(lines.join('\n'));
  process.exit(problems.length ? 1 : 0);
}
if (codex) {
  // Codex runs no hook until the owner trusts it once in /hooks, and says
  // nothing about that. So a healthy start says one line, and AGENTS.md tells
  // the agent to raise the alarm when the line is missing.
  if (!problems.length) lines.push('Ownercode safety guards: on.');
  if (standing) lines.push(standing);
  console.log(lines.join('\n'));
  process.exit(0);
}
// The owner sees only problems and notes (systemMessage). The standing note goes to the agent alone, after them.
if (lines.length || standing) {
  const text = lines.join('\n');
  console.log(JSON.stringify({ ...(lines.length ? { systemMessage: `Ownercode: ${text}` } : {}), hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: [text, standing].filter(Boolean).join('\n') } }));
}
process.exit(0);
