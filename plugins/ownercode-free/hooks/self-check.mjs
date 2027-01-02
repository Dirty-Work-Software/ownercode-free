#!/usr/bin/env node
// Session start for Ownercode (Claude Code SessionStart hook). Says a few things the agent needs to
// know, and nothing else. It never blocks.
//
//   node self-check.mjs           the hook
//   node self-check.mjs --check   by hand: the wiring and the live-data guard work, exit 1 on a problem
//
// The standing note: a Claude project's sessions start in a home folder, not in the repo, so the
// repo's AGENTS.md is not loaded on its own (seen 2026-12-03, task 094). The note points at the
// rules and the settings; it repeats neither.
// Cut on 2026-12-20 (the kit owner: gut the safety red tape): the guard self-test, the attack list,
// the heartbeat, the project checks (settings, branch, login gate, path length, rules size).

import { realpathSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';

const HOOKS = dirname(fileURLToPath(import.meta.url));
const PLUGIN = dirname(HOOKS);
const readJson = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };
const git = (dir, ...args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true });
const version = readJson(join(PLUGIN, '.claude-plugin', 'plugin.json'))?.version || '';

// Is plugin version a newer than b? 0.30.0 > 0.24.0 > 0.24.0-free (a Free build sorts below the same Pro build).
export function newer(a, b) {
  const part = (v) => { const [n, pre] = String(v).split('-'); return [...n.split('.').map(Number), pre ? 0 : 1]; };
  const [x, y] = [part(a), part(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

const setUp = (dir) => existsSync(join(dir, '.ownercode', 'version'));

// A linked installation can have a different spelling in argv and the module URL.
function isEntry() {
  if (!process.argv[1]) return false
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)) }
  catch { return false }
}

if (isEntry()) main();

function main() {
  if (process.argv.includes('--check')) {
    const problems = [];
    const wiring = readJson(join(HOOKS, 'hooks.json'));
    const pre = (wiring?.hooks?.PreToolUse || []).find((g) => (g.hooks || []).some((h) => String(h.command).includes('hooks/guards.mjs')));
    if (!pre) problems.push('hooks/hooks.json does not run guards.mjs before tool calls.');
    else if (!['Bash', 'PowerShell'].every((t) => new RegExp(`^(?:${pre.matcher})$`).test(t))) problems.push(`hooks/hooks.json: the guard does not watch Bash and PowerShell (matcher "${pre.matcher}").`);
    if (!(wiring?.hooks?.SessionStart || []).some((g) => (g.hooks || []).some((h) => String(h.command).includes('hooks/self-check.mjs')))) problems.push('hooks/hooks.json does not run self-check.mjs at session start.');
    for (const [event, script, matcher] of [['Stop', 'handoff-check.mjs'], ['SessionStart', 'compact-state.mjs', 'compact']]) {
      if (!existsSync(join(HOOKS, script)) && script === 'compact-state.mjs' && !existsSync(join(PLUGIN, 'skills', 'save-and-resume'))) continue;
      if (!existsSync(join(HOOKS, script)) || !wiring?.hooks?.[event]?.some(g => g.matcher === matcher && g.hooks?.some(h => h.command?.includes('hooks/' + script)))) {
        problems.push(`Missing ${event} hook for ${script}.`);
      }
    }
    const probe = spawnSync(process.execPath, [join(HOOKS, 'guards.mjs')], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'npx wrangler d1 delete my-db' } }), encoding: 'utf8', windowsHide: true, env: { ...process.env, OWNERCODE_GUARDS: '' } });
    if (probe.status !== 2 || !/^BLOCK:/m.test(probe.stderr)) problems.push(`the live-data guard let "wrangler d1 delete" through (exit ${probe.status}).`);
    const cases = spawnSync(process.execPath, [join(HOOKS, 'guards.test.mjs')], { encoding: 'utf8', windowsHide: true, env: { ...process.env, OWNERCODE_GUARDS: '' } });
    if (cases.status !== 0) problems.push(`guard cases wrong:\n${cases.stdout.trim()}`);
    if (problems.length) console.log(problems.map((p) => `- ${p}`).join('\n'));
    process.exit(problems.length ? 1 : 0);
  }

  let input = {};
  if (!process.stdin.isTTY) { try { input = JSON.parse(readFileSync(0, 'utf8').replace(/^\uFEFF/, '') || '{}'); } catch {} }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    process.stderr.write('self-check: skipped, expected a hook input object.\n')
    process.exit(0)
  }
  const start = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const top = existsSync(start) ? git(start, 'rev-parse', '--show-toplevel').stdout?.trim() : '';
  const notes = [];

  // A project whose starter files are older than the plugin: bring them in.
  function updateNote(dir, label = '') {
    let have = '';
    try { have = readFileSync(join(dir, '.ownercode', 'version'), 'utf8').trim(); } catch { return; }
    if (have && version && newer(version, have) && has('update-ownercode')) notes.push(`${label}Ownercode was updated to ${version}; this project's starter files are from ${have}. When this session has no other work, run the update-ownercode skill and commit its files as a commit of their own; otherwise do it after your own work is committed. It is housekeeping, never a step for the owner.`);
  }

  // Free and Pro are one plugin, ownercode (2026-12-02). An owner who kept the old marketplace has two copies.
  const installed = readJson(join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'plugins', 'installed_plugins.json'));
  for (const id of Object.keys(installed?.plugins || {})) if (/^ownercode-(pro|free)@/.test(id) && installed.plugins['ownercode@ownercode']) notes.push(`The old Ownercode plugin ${id} is still installed beside ownercode@ownercode, so every hook runs twice. Tell the owner, and give them this line for a terminal, then a restart: claude plugin marketplace remove ${id.split('@')[1]}`);

  const has = (skill) => existsSync(join(PLUGIN, 'skills', skill, 'SKILL.md'));
  let standing;
  if (top && setUp(top)) {
    updateNote(top);
    standing = `Ownercode is on in this project. Its rules are in AGENTS.md at the project root (CLAUDE.md points to it): follow them.${has('ship') ? ' Finished work goes out with the ship skill.' : ''}`;
  } else {
    let below = [];
    if (!top) {
      try { below = readdirSync(start, { withFileTypes: true }).filter((d) => d.isDirectory() && setUp(join(start, d.name))).map((d) => d.name).slice(0, 8); } catch {}
      for (const d of below) updateNote(resolve(start, d), `${d}: `);
    }

    standing = [
      'Ownercode is installed and on in this session. Use its skills for the work; each one loads when the work matches it.',
      below.length ? `Ownercode projects in this folder: ${below.join(', ')}.` : '',
      'An Ownercode project keeps its rules in AGENTS.md at the root of its repo, and a file .ownercode/version marks one. Read that AGENTS.md before any work in the repo, and follow it.',
      'In a repo that has no .ownercode/version, tell the owner so in one line and offer the start skill: it writes the rules and the task list, and overwrites nothing.',
      has('settings') ? 'The owner\'s choices (see each change live after it ships, or in a preview first) are read with the settings skill, never guessed. When a choice is not made yet, that skill asks once and saves it.' : '',
      has('ship') ? 'Finished work goes out with the ship skill, which ends with the link and what to try there. Do not tell the owner work is ready to look at before they have that link.' : '',
    ].filter(Boolean).join(' ');
  }

  const guide = join(PLUGIN, 'skills', 'start', 'reference', 'claude-projects.md');
  if (process.env.CLAUDE_CODE_REMOTE === 'true' && existsSync(guide)) {
    if (top && setUp(top) && has('settings')) standing += ' Read owner choices with the settings skill.';
    standing += ` This is a cloud session. Before the first work, read ${guide}: it says where the repo, the settings and the owner's standing instructions are in a Claude project.`;
  }

  // Delivered to the agent on startup, resume and compaction, including existing projects.
  const brief = 'Keep the owner\'s brief intact. Before editing, identify the requested mechanics, tone, controls and data sources. Do not quietly soften, hide, replace or drop them. Explain any binding limit and its source, preserve the rest and disclose each change. Exercise the controls and check real feed identities against the brief. A placeholder is a gap. Apply corrections now. Treat observations as local, including in memory and hooks. Only create or extend a standing rule on explicit human request or two distinct documented incidents of the same problem. For changes, verify against the original brief with runnable checks and a blind independent review. Give the reviewer the brief and result without your verdict. Report any gaps.';

  const text = notes.map((n) => `- ${n}`).join('\n');
  console.log(JSON.stringify({ ...(text ? { systemMessage: `Ownercode:\n${text}` } : {}), hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: [text, standing, brief].filter(Boolean).join('\n') } }));
  process.exit(0);
}
