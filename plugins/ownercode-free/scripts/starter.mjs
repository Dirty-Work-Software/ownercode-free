#!/usr/bin/env node
// Write the Ownercode starter files into a project, and later bring their
// updates in without ever overwriting a file the owner changed.
//
//   node starter.mjs setup [project]        first time
//   node starter.mjs sync [project]         after the plugin updated; always finishes
//   node starter.mjs accept <file> [project]  "I merged the kit's change by hand"
//   node starter.mjs selftest               prints nothing when healthy
//
// How it knows what the owner changed: every file it writes is also saved,
// exactly as shipped, under .ownercode/base/. A project file that still
// matches its base copy was never touched, so a new version may replace it.
// A file that differs was edited, and sync only shows what the kit changed.
// It never restores a file the owner deleted. It deletes only a file the kit
// itself retired by name (RETIRED below), and only an untouched copy.
//
// One exception to "edited means hands off": a file with a kit-rules block (AGENTS.md, between the
// ownercode:kit-rules start and end markers). The block is the kit's, so sync replaces it whole and keeps
// every line outside it. An edit inside the block is still the owner's: sync stops on that file instead.
// Why (task 104, 2026-12-06): every project fills in its AGENTS.md, so every AGENTS.md counted as edited, and a
// kit rule fix (the best-of-both question rule) never reached projects that had it in an older form.

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), '..');
const STATE = '.ownercode';

const read = (p) => (existsSync(p) ? readFileSync(p) : null);
const same = (a, b) => a !== null && b !== null && a.equals(b);
const put = (p, data) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, data); };

function files(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name), base) : [relative(base, join(dir, e.name)).replaceAll('\\', '/')]);
}

// What the kit changed, as a unified diff. Git is already required by the kit.
function diff(fromLabel, from, to) {
  const tmp = mkdtempSync(join(tmpdir(), 'ownercode-'));
  try {
    put(join(tmp, 'a'), from ?? Buffer.alloc(0));
    put(join(tmp, 'b'), to);
    try {
      execFileSync('git', ['-c', 'core.autocrlf=false', 'diff', '--no-index', '--no-color', 'a', 'b'], { cwd: tmp, encoding: 'utf8', stdio: 'pipe' });
      return '';
    } catch (e) {
      return String(e.stdout || '').split('\n').slice(4).join('\n').replace(/^/, `--- ${fromLabel}\n+++ new kit version\n`);
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

// Files the starter app carries that an existing project gets too, once it can run them (it lists the needed package in
// its package.json). The one copy lives in the app: <plugin>/reference-build/<file>. A plugin without the app (Free) adds none.
const APP_FILES = [['tests/unit/contrast.test.ts', 'vitest']];
function appFiles(project, plugin = PLUGIN) {
  let pkg = {};
  try { pkg = JSON.parse(readFileSync(join(project, 'package.json'), 'utf8')); } catch { return []; }
  const have = { ...pkg.dependencies, ...pkg.devDependencies };
  return APP_FILES.filter(([f, needs]) => needs in have && existsSync(join(plugin, 'reference-build', f))).map(([f]) => [f, join(plugin, 'reference-build', f)]);
}

const KIT_START = /<!-- ownercode:kit-rules:start[^]*?-->/, KIT_END = '<!-- ownercode:kit-rules:end -->';
function kitBlock(buf) {
  if (buf === null) return null;
  const s = buf.toString('utf8'), m = s.match(KIT_START), e = s.indexOf(KIT_END);
  if (!m || e < m.index) return null;
  return { before: s.slice(0, m.index), block: s.slice(m.index, e + KIT_END.length), after: s.slice(e + KIT_END.length) };
}

function apply(starter, project, extra = []) {
  const report = { written: [], kept: [], conflicts: [], blocks: [] };
  for (const [f, src] of [...files(starter).map((x) => [x, join(starter, x)]), ...extra]) {
    const next = read(src);
    const base = read(join(project, STATE, 'base', f));
    const cur = read(join(project, f));
    if (same(next, base)) continue;                           // kit did not change it
    if (cur === null && base !== null) { report.kept.push(f); continue; } // owner deleted it
    if (cur === null || same(cur, base)) {                    // new, or never touched
      put(join(project, f), next);
      put(join(project, STATE, 'base', f), next);
      report.written.push(f);
    } else if (same(cur, next)) {
      put(join(project, STATE, 'base', f), next);             // already matches
    } else {
      const [n, c, b] = [kitBlock(next), kitBlock(cur), kitBlock(base)];
      if (n && c && (!b || c.block === b.block)) {             // the kit's block, untouched: replace only it
        put(join(project, f), c.before + n.block + c.after);
        put(join(project, STATE, 'base', f), next);
        report.blocks.push(f);
        continue;
      }
      report.conflicts.push({ f, inBlock: Boolean(n && c), diff: base ? diff('kit version you have', base, next) : diff('your file', cur, next) });
    }
  }
  return report;
}

// Files the kit no longer ships. 2026-12-09 (task 111): Ownercode is for Claude Code only, so the Codex project settings left.
// Sync removes one only when the project's copy is still exactly what the kit wrote (it matches its base copy). A copy the
// owner changed stays, and is named once. The list is by name, never worked out from "not in the starter": Free's starter
// holds fewer files than Pro's, and a link that moves between the two must never lose a file that way.
const RETIRED = ['.codex/hooks.json', '.codex/rules/ownercode.rules'];
function retire(project, list = RETIRED) {
  const out = { removed: [], yours: [] };
  const prune = (p, stop) => { for (let d = dirname(p); d.length > stop.length; d = dirname(d)) { try { rmdirSync(d); } catch { break; } } };   // folders it left empty
  for (const f of list) {
    const basePath = join(project, STATE, 'base', f), base = read(basePath), cur = read(join(project, f));
    if (base === null) continue;                          // the kit never wrote it here, or an earlier sync settled it
    if (cur !== null && same(cur, base)) { rmSync(join(project, f)); prune(join(project, f), project); out.removed.push(f); }
    else if (cur !== null) out.yours.push(f);
    rmSync(basePath); prune(basePath, join(project, STATE, 'base'));   // either way the kit is done with it, so it is said once
  }
  return out;
}

// Free and Pro became one plugin, ownercode (2026-12-02); Pro was ownercode-pro. Sync renames the plugin in the
// project's own files and in their base copies alike, so an untouched file still matches its base and is replaced,
// and an edited one keeps the owner's edits with only the name changed. The .ownercode-pro/ folder keeps its name.
const OLD_NAME = [[/(?<![.\w-])ownercode-pro:/g, 'ownercode:'], [/ownercode-pro@ownercode-pro/g, 'ownercode@ownercode'], [/mcp__ownercode-pro__/g, 'mcp__ownercode__']];
function renameOld(starter, project) {
  const top = (d) => (existsSync(join(project, d)) ? readdirSync(join(project, d)).filter((n) => n.endsWith('.md')).map((n) => `${d}/${n}`) : []);
  const names = new Set([...files(starter), '.claude/settings.local.json', ...top('docs'), ...top('tasks')]);
  const out = [];
  for (const f of names) for (const p of [join(project, f), join(project, STATE, 'base', f)]) {
    const cur = read(p);
    if (!cur) continue;
    const next = OLD_NAME.reduce((t, [re, to]) => t.replace(re, to), cur.toString('utf8'));
    if (next !== cur.toString('utf8')) { writeFileSync(p, next); if (!p.includes(join(STATE, 'base'))) out.push(f); }
  }
  return out;
}

function accept(starter, project, f) {
  const next = read(join(starter, f));
  if (!next) throw new Error(`${f} is not a starter file.`);
  put(join(project, STATE, 'base', f), next);
}

function version() {
  const m = read(join(PLUGIN, '.claude-plugin', 'plugin.json'));   // the source folder has none: its selftest runs as "dev"
  return m ? JSON.parse(m).version : 'dev';
}

function run(cmd, args) {
  const starter = join(PLUGIN, 'starter');
  if (cmd === 'accept') {
    accept(starter, args[1] || process.cwd(), args[0]);
    console.log(`${args[0]}: marked as merged. Run sync again to finish.`);
    return 0;
  }
  const project = args[0] || process.cwd();
  if (cmd === 'setup' && existsSync(join(project, STATE, 'version'))) {
    console.log('Ownercode is already set up in this project. Run sync instead.');
    return 1;
  }
  for (const f of cmd === 'sync' ? renameOld(starter, project) : []) console.log(`renamed   ${f} (ownercode-pro is now ownercode)`);
  const r = apply(starter, project, cmd === 'sync' ? appFiles(project) : []);
  for (const f of r.written) console.log(`wrote     ${f}`);
  for (const f of r.blocks) console.log(`updated   ${f} (the kit's rules block; your lines outside it are kept)`);
  for (const f of r.kept) console.log(`skipped   ${f} (you deleted it; not restored)`);
  if (cmd === 'sync') {
    const gone = retire(project);
    for (const f of gone.removed) console.log(`removed   ${f} (Ownercode no longer ships it, and you never changed it)`);
    for (const f of gone.yours) console.log(`kept      ${f} (yours: you changed it. Ownercode no longer ships or updates it, so keep it or delete it as you like)`);
    return finishSync(starter, project, r);
  }
  // setup: a file that was already there is shown in full, and setup counts as done only once none is left.
  if (!r.conflicts.length) put(join(project, STATE, 'version'), version() + '\n');
  for (const c of r.conflicts) {
    console.log(`\nCHANGED BY YOU, NOT OVERWRITTEN: ${c.f}`);
    console.log(c.diff || '(no text difference)');
  }
  if (r.conflicts.length) {
    console.log(`\nSTOPPED on ${r.conflicts.length} file(s) you changed. Nothing in them was touched.`);
    console.log('Merge the kit lines you want by hand, then run: node <plugin>/scripts/starter.mjs accept <file>');
    return 1;
  }
  console.log(r.written.length || r.blocks.length ? `Ownercode starter ${version()} is in place.` : `Up to date: Ownercode starter ${version()}.`);
  return 0;
}

// A sync always finishes. A file the owner changed is kept as it is; what the kit changed in it goes to
// .ownercode/kit-changes.md, and .ownercode/version moves on anyway, so the session-start note stops.
// Why (2026-12-08): sync used to stop on such files and hold the version back. In a client project that left
// renamed files unsaved mid-update, a "waiting on you" item for the owner, and the same note at every session start.
const CHANGES = 'kit-changes.md';
const BIG = 20000;   // a diff this long (a page the project rebuilt as its own) is pointed to, not copied
function finishSync(starter, project, r) {
  put(join(project, STATE, 'version'), version() + '\n');
  const file = join(project, STATE, CHANGES);
  for (const c of r.conflicts) console.log(`kept      ${c.f} (yours; what the kit changed is in ${STATE}/${CHANGES})`);
  if (!r.conflicts.length) {
    if (existsSync(file)) rmSync(file);
    console.log(r.written.length || r.blocks.length ? `Ownercode starter ${version()} is in place.` : `Up to date: Ownercode starter ${version()}.`);
    return 0;
  }
  const parts = r.conflicts.map((c) => {
    const why = c.inBlock ? 'An edit inside the kit-rules block. Move it above the start marker (into "This project\'s own rules"), put the kit\'s block back as it was, then run sync again.\n\n'
      : kitBlock(read(join(starter, c.f))) && !kitBlock(read(join(project, c.f))) ? 'Your copy has no kit-rules block yet. The update-ownercode skill moves it to the new layout once: your own lines above the block, the kit\'s block below.\n\n' : '';
    const body = !c.diff ? '(no text difference)'
      : c.diff.length > BIG ? `(${Math.round(c.diff.length / 1024)} KB of changes, too long to copy here. The kit's version is starter/${c.f} in the plugin: compare the two.)`
      : '```diff\n' + c.diff.trimEnd() + '\n```';
    return `## ${c.f}\n\n${why}${body}\n`;
  });
  put(file, `# What the kit changed in files you changed\n\nOwnercode ${version()}. Your files were not touched. Each part is an offer, not a task: bring in what you want by hand, then run \`node <plugin>/scripts/starter.mjs accept <file>\` and sync again, and that part goes away. Sync rewrites this file each time.\n\n${parts.join('\n')}`);
  console.log(`Ownercode starter ${version()} is in place. ${r.conflicts.length} file(s) you changed were kept as they are; nothing waits on you.`);
  return 0;
}

// The one rule this script must never break is "never overwrite an owner's
// edit". This proves it on throwaway folders, and says nothing when it holds.
function selftest() {
  const tmp = mkdtempSync(join(tmpdir(), 'ownercode-selftest-'));
  const fail = [];
  const check = (ok, msg) => ok || fail.push(msg);
  try {
    const v1 = join(tmp, 'v1'), v2 = join(tmp, 'v2'), p = join(tmp, 'project');
    for (const [f, a, b] of [['AGENTS.md', 'rules 1\n', 'rules 2\n'], ['docs/x.md', 'x 1\n', 'x 2\n'],
      ['docs/gone.md', 'g 1\n', 'g 2\n'], ['tasks/same.md', 's\n', 's\n']]) {
      put(join(v1, f), a); put(join(v2, f), b);
    }
    put(join(v2, 'docs/new.md'), 'brand new\n');
    put(join(p, 'docs/x.md'), 'the owner already had this\n');

    let r = apply(v1, p);
    check(r.conflicts.map((c) => c.f).join() === 'docs/x.md', 'setup overwrote or ignored a file that was already there');
    check(String(read(join(p, 'docs/x.md'))) === 'the owner already had this\n', 'setup changed a file it did not write');
    rmSync(join(p, 'docs/x.md')); r = apply(v1, p);
    check(r.written.join() === 'docs/x.md' && !r.conflicts.length, 'setup did not finish once the clash was gone');

    writeFileSync(join(p, 'AGENTS.md'), 'rules 1\nmy own rule\n');   // owner edits
    rmSync(join(p, 'docs/gone.md'));                                // owner deletes
    r = apply(v2, p);
    check(String(read(join(p, 'AGENTS.md'))) === 'rules 1\nmy own rule\n', 'SYNC OVERWROTE AN OWNER EDIT');
    check(r.conflicts.length === 1 && /-rules 1\n\+rules 2/.test(r.conflicts[0].diff), 'sync did not show what the kit changed');
    check(String(read(join(p, 'docs/x.md'))) === 'x 2\n', 'sync did not update an untouched file');
    check(String(read(join(p, 'docs/new.md'))) === 'brand new\n', 'sync did not add a new kit file');
    check(!existsSync(join(p, 'docs/gone.md')) && r.kept.includes('docs/gone.md'), 'sync restored a file the owner deleted');

    // A sync always finishes: the owner's file kept, the version moved on, the kit's change written down.
    const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
    const changes = join(p, STATE, CHANGES);
    check(quiet(() => finishSync(v2, p, apply(v2, p))) === 0, 'sync stopped on a file the owner changed');
    check(String(read(join(p, STATE, 'version'))) === version() + '\n', 'sync held the version back over a file the owner changed');
    check(String(read(join(p, 'AGENTS.md'))) === 'rules 1\nmy own rule\n' && /## AGENTS\.md[^]*-rules 1\n\+rules 2/.test(String(read(changes))), 'sync did not write the kit\'s change down, or touched the owner\'s file');

    accept(v2, p, 'AGENTS.md');
    quiet(() => finishSync(v2, p, apply(v2, p)));
    check(!existsSync(changes), 'the kit-changes file stayed after the last file was accepted');
    r = apply(v2, p);
    check(!r.conflicts.length && !r.written.length, 'sync kept reporting a file after accept');

    // A file the kit retired: an untouched copy goes, a changed copy stays and is said once, and no other file is touched.
    const o1 = join(tmp, 'o1'), o2 = join(tmp, 'o2'), op = join(tmp, 'retired');
    for (const f of ['.codex/hooks.json', '.codex/rules/ownercode.rules', 'docs/left.md']) put(join(o1, f), `${f} 1\n`);
    put(join(o1, 'AGENTS.md'), 'rules\n'); put(join(o2, 'AGENTS.md'), 'rules\n');
    apply(o1, op);
    writeFileSync(join(op, '.codex/rules/ownercode.rules'), 'my own rule\n');
    apply(o2, op);
    let gone = retire(op);
    check(gone.removed.join() === '.codex/hooks.json' && !existsSync(join(op, '.codex/hooks.json')), 'sync did not remove an untouched file the kit retired');
    check(gone.yours.join() === '.codex/rules/ownercode.rules' && String(read(join(op, '.codex/rules/ownercode.rules'))) === 'my own rule\n', 'SYNC DELETED AN OWNER EDIT of a file the kit retired');
    check(existsSync(join(op, 'docs/left.md')), 'sync deleted a file that is not on the retired list');
    check(!existsSync(join(op, STATE, 'base', '.codex')), 'sync kept the base copy of a retired file');
    gone = retire(op);
    check(!gone.removed.length && !gone.yours.length, 'sync named a retired file twice');
    const oq = join(tmp, 'retired-clean'); apply(o1, oq); apply(o2, oq); retire(oq);
    check(!existsSync(join(oq, '.codex')) && existsSync(join(oq, 'AGENTS.md')), 'sync left the empty folder of the retired files');

    // The kit-rules block: replaced whole, the owner's lines outside it kept; an edit inside it stops sync.
    const k1 = join(tmp, 'k1'), k2 = join(tmp, 'k2'), kp = join(tmp, 'kitblock');
    const S = '<!-- ownercode:kit-rules:start. kit -->', E = '<!-- ownercode:kit-rules:end -->';
    put(join(k1, 'AGENTS.md'), `# NAME\nsummary\n${S}\nkit rule 1\n${E}\n`); put(join(k2, 'AGENTS.md'), `# NAME\nsummary\n${S}\nkit rule 1, better\n${E}\n`);
    apply(k1, kp);
    writeFileSync(join(kp, 'AGENTS.md'), `# Shine\nwe clean windows\n${S}\nkit rule 1\n${E}\nmy note\n`);
    r = apply(k2, kp);
    check(String(read(join(kp, 'AGENTS.md'))) === `# Shine\nwe clean windows\n${S}\nkit rule 1, better\n${E}\nmy note\n` && r.blocks.join() === 'AGENTS.md' && !r.conflicts.length, 'sync did not replace only the kit-rules block');
    check(!apply(k2, kp).blocks.length, 'sync kept replacing a kit-rules block that was current');
    const k3 = join(tmp, 'k3'); put(join(k3, 'AGENTS.md'), `# NAME\nsummary\n${S}\nkit rule 1, best\n${E}\n`);
    writeFileSync(join(kp, 'AGENTS.md'), `# Shine\n${S}\nkit rule 1, better, and mine\n${E}\n`);
    r = apply(k3, kp);
    check(String(read(join(kp, 'AGENTS.md'))) === `# Shine\n${S}\nkit rule 1, better, and mine\n${E}\n` && r.conflicts[0]?.inBlock, 'SYNC OVERWROTE AN OWNER EDIT inside the kit-rules block');

    // The old plugin name: renamed in the owner's file and its base copy; an untouched file then takes the new kit text.
    const v3 = join(tmp, 'v3'), q = join(tmp, 'renamed');
    put(join(v1, 'CLAUDE.md'), 'run /ownercode-pro:tasks next\n'); put(join(v3, 'CLAUDE.md'), 'run /ownercode:tasks next, then ship\n');
    put(join(v1, '.claude/settings.json'), '{"enabledPlugins":{"ownercode-pro@ownercode-pro":true}}\n'); put(join(v3, '.claude/settings.json'), '{"enabledPlugins":{"ownercode@ownercode":true}}\n');
    apply(v1, q);
    writeFileSync(join(q, '.claude/settings.json'), '{"enabledPlugins":{"ownercode-pro@ownercode-pro":true},"env":{"MINE":"1"}}\n');
    put(join(q, 'docs/notes.md'), 'see .ownercode-pro/ship.json and /ownercode-pro:ship\n');
    const renamed = renameOld(v3, q).sort().join();
    r = apply(v3, q);
    check(renamed === '.claude/settings.json,CLAUDE.md,docs/notes.md', 'sync did not rename the old plugin name: ' + renamed);
    check(String(read(join(q, 'CLAUDE.md'))) === 'run /ownercode:tasks next, then ship\n', 'sync did not replace an untouched file after the rename');
    check(String(read(join(q, '.claude/settings.json'))).includes('"ownercode@ownercode":true},"env":{"MINE":"1"}') && !r.conflicts.length, 'sync lost an owner edit in a renamed file');
    check(String(read(join(q, 'docs/notes.md'))) === 'see .ownercode-pro/ship.json and /ownercode:ship\n', 'sync renamed the .ownercode-pro/ folder');

    // A file from the app: a project that lists vitest gets it, one without does not, a plugin without the app adds none,
    // and an edited copy is never overwritten.
    const plug = join(tmp, 'plug'), app = join(tmp, 'app'), bare = join(tmp, 'bare'), test = 'tests/unit/contrast.test.ts';
    put(join(plug, 'reference-build', test), 'test 1\n');
    put(join(app, 'package.json'), '{"devDependencies":{"vitest":"1"}}'); put(join(bare, 'package.json'), '{"dependencies":{"astro":"1"}}');
    check(appFiles(app, plug).length === 1 && !appFiles(bare, plug).length && !appFiles(app, join(tmp, 'nowhere')).length, 'sync did not limit the app test to a project with vitest');
    apply(v1, app, appFiles(app, plug));
    check(String(read(join(app, test))) === 'test 1\n', 'sync did not write the app test');
    put(join(plug, 'reference-build', test), 'test 2\n'); writeFileSync(join(app, test), 'my pairs\n');
    r = apply(v1, app, appFiles(app, plug));
    check(r.conflicts.some((c) => c.f === test) && String(read(join(app, test))) === 'my pairs\n', 'sync overwrote an edited app test');
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  if (!fail.length) return 0;
  console.error(`STARTER SYNC: ${fail.length} problem(s).`);
  for (const f of fail) console.error(`  ${f}`);
  return 1;
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'selftest') process.exit(selftest());
if (!['setup', 'sync', 'accept'].includes(cmd)) {
  console.error('usage: node starter.mjs setup|sync [project] | accept <file> [project] | selftest');
  process.exit(2);
}
process.exit(run(cmd, args));
