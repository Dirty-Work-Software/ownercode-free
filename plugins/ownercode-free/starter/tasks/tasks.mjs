#!/usr/bin/env node
// Read the task headers (the frontmatter between the first two --- lines) so a
// session does not open every task file to find its work. The Markdown files
// stay the only copy; nothing here is stored.
//
//   node tasks/tasks.mjs next                        the task to work now
//   node tasks/tasks.mjs list [--fields a,b] [--archived]
//   node tasks/tasks.mjs check                       prints nothing when healthy
//   node tasks/tasks.mjs next-number [rest-of-name]  with a name, also creates the file
//   node tasks/tasks.mjs sql "<query>"               table: tasks (Node 22.13 or newer)
//   node tasks/tasks.mjs page                        writes tasks/board/board.json for the task page
//   node tasks/tasks.mjs selftest                    prints nothing when healthy
//   --dir <folder>   the tasks folder, when it is not ./tasks
//
// Projects that write `blockedBy` instead of `depends_on`, have no `priority`,
// or keep done tasks in tasks/ with no archive folder work too.

import { readFileSync, writeFileSync, readdirSync, existsSync, openSync, closeSync, unlinkSync, statSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const STATUSES = ['pending', 'in_progress', 'blocked', 'skipped', 'done', 'cancelled'];
const KINDS = ['code', 'content', 'config', 'chore'];
const RANK = { critical: 0, high: 1, medium: 2, low: 3 };
const MAX = 30000; // one tool result

// One frontmatter block: `key: value`, `key: [a, b]`, or a key followed by `  - item` lines.
// An unquoted value loses a trailing ` # comment`, as YAML does.
export function header(text) {
  const m = text.replace(/^﻿/, '').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const h = {};
  let last = null;
  for (const line of m[1].split(/\r?\n/)) {
    const item = line.match(/^\s*-\s+(.*)$/);
    if (item && last && Array.isArray(h[last])) { h[last].push(value(item[1])); continue; }
    const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!kv) continue;
    last = kv[1];
    const v = value(kv[2]);
    h[last] = v === '' ? [] : /^\[.*\]$/.test(v) ? v.slice(1, -1).split(',').map(value).filter(Boolean) : v;
  }
  return h;
}
function value(s) {
  s = s.trim();
  const q = s.match(/^(["'])(.*?)\1/);
  return q ? q[2] : s.replace(/\s+#.*$/, '').trim();
}

// "035" and "35" are the same number; "351.05" is its own.
const numKey = (s) => s?.match(/^\d+(?:\.\d+)*/)?.[0].split('.').map(Number).join('.') ?? null;
const numCmp = (a, b) => {
  const x = (a ?? '').split('.').map(Number), y = (b ?? '').split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1);
  return 0;
};
const list = (v) => (Array.isArray(v) ? v : v ? [v] : []);
const str = (v) => (Array.isArray(v) ? v.join(', ') : v ?? '');

export function load(dir) {
  const tasks = [], bad = [];
  for (const [folder, archived] of [[dir, false], [join(dir, 'archive'), true]]) {
    if (!existsSync(folder)) continue;
    for (const f of readdirSync(folder).filter((n) => n.endsWith('.md') && !/^(readme|lessons)\.md$/i.test(n))) {
      let h, text;
      try { text = readFileSync(join(folder, f), 'utf8'); h = header(text); } catch (e) { bad.push(`${f}: cannot read (${e.code || e.message})`); continue; }
      // next-number creates the file empty; still empty means the session stopped before writing it.
      if (!text.trim()) { bad.push(`${f}: empty file. Write the task into it, or remove it if nobody uses that number.`); continue; }
      if (!h || (h.id === undefined && h.status === undefined)) continue; // a report or note, not a task
      const id = str(h.id) || f.replace(/\.md$/, '');
      tasks.push({
        ...h, file: (archived ? 'archive/' : '') + f, archived, id, num: numKey(id) ?? numKey(f),
        title: str(h.title), status: str(h.status), kind: str(h.kind), priority: str(h.priority),
        depends_on: list(h.depends_on ?? h.blockedBy ?? h.blocked_by), scope: str(h.scope),
      });
    }
  }
  return { tasks, bad };
}

// The task page's data: what the owner reads on the page, nothing more. The plain-English
// paragraph, the links in the file and the last dated Notes heading; never the whole file.
export function pageData(tasks, dir) {
  const section = (text, name) => text.match(new RegExp(`^## ${name}\\s*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'))?.[1].trim() || '';
  const rows = tasks.map((t) => {
    let text = '';
    try { text = readFileSync(join(dir, t.file), 'utf8'); } catch {}
    const plain = section(text, 'In Plain English').split(/\n\s*\n/)[0].replace(/\s+/g, ' ').slice(0, 400);
    const links = [...new Set(text.match(/https:\/\/[^\s)<>\]"'`]+/g) || [])].slice(0, 5);
    const dates = [...section(text, 'Notes').matchAll(/^### (\d{4}-\d{2}-\d{2})/gm)].map((m) => m[1]).sort();
    return { id: t.id, title: t.title, status: t.status || 'pending', priority: t.priority, kind: t.kind, archived: t.archived, plain, links, updated: str(t.updated) || dates.at(-1) || '' };
  });
  const { working, ready } = next(tasks);
  return { generated: new Date().toISOString(), next: [...working, ...ready].slice(0, 3).map((t) => t.id), tasks: rows };
}

// A dependency names a full id (002-CODE) or a number (005). Met when a task it names is done or archived.
function finder(tasks) {
  return (dep) => {
    const exact = tasks.filter((t) => t.id === dep);
    return exact.length ? exact : tasks.filter((t) => t.num && t.num === numKey(dep));
  };
}

export function next(tasks) {
  const find = finder(tasks), open = tasks.filter((t) => !t.archived);
  const met = (t) => t.depends_on.every((d) => find(d).some((x) => x.archived || x.status === 'done'));
  const ready = open.filter((t) => t.status === 'pending' && met(t))
    .sort((a, b) => (RANK[a.priority] ?? 2) - (RANK[b.priority] ?? 2) || numCmp(a.num, b.num));
  return { working: open.filter((t) => t.status === 'in_progress'), ready, waiting: open.filter((t) => ['blocked', 'skipped'].includes(t.status)) };
}

// Tasks that wait on each other never become ready, and `next` only says that nothing is ready.
// An edge is an unmet dependency between two open tasks; each cycle is reported one time.
function cycles(tasks, find) {
  const live = new Set(tasks.filter((t) => !t.archived && !['done', 'cancelled'].includes(t.status)));
  const edges = (t) => t.depends_on.map(find).filter((hit) => !hit.some((x) => x.archived || x.status === 'done')).flat().filter((x) => live.has(x));
  const out = [], seen = new Set(), state = new Map(), path = [];
  const visit = (t) => {
    state.set(t, 1); path.push(t);
    for (const d of edges(t)) {
      if (state.get(d) === 1) {
        const ring = path.slice(path.indexOf(d)), key = ring.map((x) => x.file).sort().join('|');
        if (!seen.has(key)) { seen.add(key); out.push(`dependency cycle, none of these can start: ${[...ring, d].map((x) => x.id).join(' -> ')}`); }
      } else if (!state.has(d)) visit(d);
    }
    path.pop(); state.set(t, 2);
  };
  for (const t of live) if (!state.has(t)) visit(t);
  return out;
}

// Allowed values come from the template line in tasks/README.md (`status: pending  # pending | done`).
function allowed(dir, field, fallback) {
  let text = '';
  try { text = readFileSync(join(dir, 'README.md'), 'utf8'); } catch {}
  const m = text.match(new RegExp(`^${field}:[^#\\n]*#([^\\n]*)$`, 'm'));
  return m ? m[1].split('|').map((s) => s.trim()).filter(Boolean) : fallback;
}

export function check(dir, { tasks, bad }) {
  const out = [...bad], statuses = allowed(dir, 'status', STATUSES), kinds = allowed(dir, 'kind', KINDS), find = finder(tasks);
  for (const t of tasks) {
    if (!t.status) out.push(`${t.file}: no status`);
    else if (!statuses.includes(t.status)) out.push(`${t.file}: unknown status "${t.status}" (allowed: ${statuses.join(', ')})`);
    if (t.kind && !kinds.includes(t.kind)) out.push(`${t.file}: unknown kind "${t.kind}" (allowed: ${kinds.join(', ')})`);
    if (!t.archived) for (const d of t.depends_on) if (!find(d).length) out.push(`${t.file}: depends on ${d}, which no task has`);
  }
  out.push(...cycles(tasks, find));
  const byNum = new Map();
  for (const t of tasks) if (t.num) byNum.set(t.num, [...(byNum.get(t.num) || []), t.file]);
  for (const files of byNum.values()) if (files.length > 1) out.push(`duplicate number ${basename(files[0]).match(/^[\d.]+\d/)?.[0] ?? files[0]}: ${files.join(', ')}`);
  const working = tasks.filter((t) => !t.archived && t.status === 'in_progress');
  if (working.length > 1) out.push(`${working.length} tasks are in_progress (only one at a time): ${working.map((t) => t.id).join(', ')}`);
  return out;
}

// The lock keeps two sessions in this folder from taking the same number. With a name, the
// file is created before the lock is let go, so the number is taken the moment it is printed.
// ponytail: one lock per tasks folder; two git worktrees still race until they merge.
export function nextNumber(dir, rest) {
  const lock = join(tmpdir(), `ownercode-tasks-${createHash('sha1').update(resolve(dir).toLowerCase()).digest('hex').slice(0, 12)}.lock`);
  for (let i = 0; ; i++) {
    try { closeSync(openSync(lock, 'wx')); break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try { if (Date.now() - statSync(lock).mtimeMs > 10000) { unlinkSync(lock); continue; } } catch { continue; }
      if (i > 50) throw new Error(`${lock} is held by another session. Try again.`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  try {
    const names = [dir, join(dir, 'archive')].flatMap((d) => (existsSync(d) ? readdirSync(d) : []));
    const nums = names.filter((n) => !/^\d{4}-\d{2}-\d{2}/.test(n)).map((n) => n.match(/^(\d+)/)?.[1]).filter(Boolean); // a dated note is not a task number
    const n = String(Math.max(0, ...nums.map(Number)) + 1).padStart(3, '0');
    if (!rest) return n;
    const file = join(dir, `${n}-${rest.replace(/\.md$/, '')}.md`);
    writeFileSync(file, '', { flag: 'wx' });
    return file;
  } finally { try { unlinkSync(lock); } catch {} }
}

async function sql(tasks, query) {
  process.removeAllListeners('warning'); // node:sqlite prints an "experimental" warning
  let DatabaseSync;
  try { ({ DatabaseSync } = await import('node:sqlite')); } catch { throw new Error(`sql needs Node 22.13 or newer (this is ${process.version}). The other commands work.`); }
  // SQLite column names ignore case, so `Title` and `title` are one column; the first value that is set wins.
  const flat = tasks.map((t) => Object.entries(t).reduce((o, [k, v]) => { const l = k.toLowerCase(); if (str(o[l]) === '') o[l] = v; return o; }, {}));
  const cols = [...new Set(['id', 'num', 'title', 'status', 'kind', 'priority', 'depends_on', 'scope', 'archived', 'file', ...flat.flatMap(Object.keys)])];
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE tasks (${cols.map((c) => `"${c}"`).join(', ')})`);
  const ins = db.prepare(`INSERT INTO tasks VALUES (${cols.map(() => '?').join(', ')})`);
  for (const t of flat) ins.run(...cols.map((c) => (c === 'archived' ? (t.archived ? 1 : 0) : t[c] === undefined ? null : str(t[c]))));
  const rows = db.prepare(query).all();
  return rows.length ? [Object.keys(rows[0]).join('\t'), ...rows.map((r) => Object.values(r).join('\t'))] : ['(no rows)'];
}

const row = (t) => [t.id, t.title, t.priority || '-', t.depends_on.length ? `deps: ${t.depends_on.join(', ')}` : 'deps: none', t.scope && `scope: ${t.scope.length > 160 ? t.scope.slice(0, 160) + '...' : t.scope}`].filter(Boolean).join(' | ');
function print(lines) {
  let size = 0, i = 0;
  for (; i < lines.length && size + lines[i].length < MAX; i++) size += lines[i].length + 1;
  console.log(lines.slice(0, i).join('\n'));
  if (i < lines.length) console.log(`... ${lines.length - i} more lines. Narrow it: --fields, or sql "SELECT ... WHERE ...".`);
}

function selftest() {
  const tmp = mkdtempSync(join(tmpdir(), 'ownercode-tasks-')), dir = join(tmp, 'tasks');
  const put = (f, h) => writeFileSync(join(dir, f), `---\n${h}\n---\n\n## In Plain English\nx\n`);
  try {
    mkdirSync(join(dir, 'archive'), { recursive: true });
    writeFileSync(join(dir, 'README.md'), '```\nstatus: pending  # pending | in_progress | blocked | done\nkind: code  # code | chore\n```\n');
    put('archive/001-CODE-a.md', 'id: 001-CODE\ntitle: "A # not a comment"\nstatus: done');
    put('002-CODE-b.md', 'id: 002-CODE\ntitle: B\nkind: code\nstatus: pending   # pending | done\npriority: low\ndepends_on: [001-CODE]');
    put('003-CODE-c.md', 'id: 003-CODE\ntitle: C\nkind: code\nstatus: pending\npriority: high\ndepends_on:\n- 004-CODE');
    put('004-CODE-d.md', 'id: 004-CODE\ntitle: D\nkind: chore\nstatus: blocked\npriority: high\ndepends_on: []');
    writeFileSync(join(dir, '005-e.md'), '﻿---\r\nid: 005\r\ntitle: E\r\nstatus: pending\r\nblockedBy: [1]\r\n---\r\n'); // no priority = medium
    writeFileSync(join(dir, '006-report.md'), '# Sweep report\nno frontmatter\n');
    writeFileSync(join(dir, '2026-10-28-notes.md'), 'a dated note\n');

    let s = load(dir);
    assert.equal(s.tasks.find((t) => t.num === '1').title, 'A # not a comment');
    assert.equal(s.tasks.find((t) => t.num === '2').status, 'pending');
    assert.deepEqual(s.tasks.find((t) => t.num === '3').depends_on, ['004-CODE']);
    assert.deepEqual(s.tasks.find((t) => t.num === '5').depends_on, ['1']);
    assert.equal(s.tasks.length, 5, 'a file with no frontmatter is not a task');
    assert.deepEqual(next(s.tasks).ready.map((t) => t.id), ['005', '002-CODE'], 'next: medium before low, unmet deps left out');
    assert.deepEqual(next(s.tasks).waiting.map((t) => t.id), ['004-CODE']);
    assert.deepEqual(check(dir, s), []);

    assert.equal(nextNumber(dir), '007');
    assert.match(nextNumber(dir, 'CODE-new-thing'), /007-CODE-new-thing\.md$/);
    assert.equal(nextNumber(dir), '008', 'a named number is taken at once');
    assert.match(check(dir, load(dir)).join(), /007-CODE-new-thing\.md: empty file/, 'check names a numbered file nobody wrote');
    put('007-CODE-new-thing.md', 'id: 007-CODE\ntitle: New\nstatus: done');

    put('005-CODE-dup.md', 'id: 005-CODE\ntitle: dup\nkind: thing\nstatus: in-progress\ndepends_on: [099]');
    put('008-CODE-f.md', 'id: 008-CODE\ntitle: F\nstatus: in_progress');
    put('009-CODE-g.md', 'id: 009-CODE\ntitle: G\nstatus: in_progress');
    s = load(dir);
    assert.deepEqual(next(s.tasks).working.map((t) => t.id), ['008-CODE', '009-CODE']);
    const p = check(dir, s).join('\n');
    for (const want of ['unknown status "in-progress"', 'unknown kind "thing"', 'duplicate number 005:', '2 tasks are in_progress', 'depends on 099']) assert.ok(p.includes(want), `check missed: ${want}\n${p}`);
    assert.ok(!p.includes('dependency cycle'), `check saw a cycle where there is none\n${p}`);

    put('010-CODE-h.md', 'id: 010-CODE\ntitle: H\nstatus: pending\ndepends_on: [011-CODE]');
    put('011-CODE-i.md', 'id: 011-CODE\ntitle: I\nstatus: pending\ndepends_on: [012-CODE]');
    put('012-CODE-j.md', 'id: 012-CODE\ntitle: J\nstatus: blocked\ndepends_on: [010-CODE, 007-CODE]');
    put('013-CODE-k.md', 'id: 013-CODE\ntitle: K\nstatus: pending\ndepends_on: [013-CODE]');
    const c = check(dir, load(dir)).filter((l) => l.includes('dependency cycle'));
    assert.deepEqual(c, ['dependency cycle, none of these can start: 010-CODE -> 011-CODE -> 012-CODE -> 010-CODE', 'dependency cycle, none of these can start: 013-CODE -> 013-CODE'], 'check names each cycle one time');
    put('011-CODE-i.md', 'id: 011-CODE\ntitle: I\nstatus: done\ndepends_on: [012-CODE]');
    assert.equal(check(dir, load(dir)).filter((l) => l.includes('010-CODE ->')).length, 0, 'a done task breaks the cycle');
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i < 0 ? undefined : argv.splice(i, 2)[1]; };
const flag = (name) => { const i = argv.indexOf(name); return i >= 0 && argv.splice(i, 1).length > 0; };
const dir = resolve(opt('--dir') ?? 'tasks');
const fields = opt('--fields')?.split(',');
const archivedToo = flag('--archived');
const [cmd, arg] = argv;
try {
  if (cmd === 'selftest') selftest();
  else if (!['next', 'list', 'check', 'next-number', 'sql', 'page'].includes(cmd)) {
    console.error('usage: node tasks.mjs next | list [--fields a,b] [--archived] | check | next-number [rest-of-name] | sql "<query>" | page | selftest  [--dir tasks]');
    process.exit(2);
  } else if (!existsSync(dir)) throw new Error(`${dir} is not a folder. Run from the project root, or pass --dir.`);
  else if (cmd === 'next-number') console.log(nextNumber(dir, arg));
  else {
    const s = load(dir);
    if (cmd === 'page') {
      const data = pageData(s.tasks, dir), out = join(dir, 'board');
      mkdirSync(out, { recursive: true });
      writeFileSync(join(out, 'board.json'), JSON.stringify(data) + '\n');
      if (s.bad.length) console.error(s.bad.join('\n'));
      console.log(`task page data: ${data.tasks.length} tasks`);
    } else if (cmd === 'check') { const p = check(dir, s); if (p.length) { print(p); process.exitCode = 1; } }
    else if (cmd === 'sql') print(await sql(s.tasks, arg || 'SELECT id, status, title FROM tasks WHERE archived = 0'));
    else if (cmd === 'list') {
      const f = fields ?? ['id', 'status', 'priority', 'title'];
      print(s.tasks.filter((t) => archivedToo || !t.archived).map((t) => f.map((k) => (k === 'title' && !fields ? t.title.slice(0, 70) : str(t[k]) || '-')).join(' | ')));
    } else {
      const { working, ready, waiting } = next(s.tasks);
      const lines = [...working.map((t) => `IN PROGRESS: ${row(t)}`), ...ready.slice(0, 10).map(row)];
      if (ready.length > 10) lines.push(`... ${ready.length - 10} more ready`);
      if (!working.length && !ready.length) lines.push('No pending task has its dependencies met.');
      if (waiting.length) lines.push(`Waiting on the owner: ${waiting.map((t) => `${t.id} (${t.status})`).join(', ')}`);
      print(lines);
    }
  }
} catch (e) { console.error(e.message); process.exit(1); }
