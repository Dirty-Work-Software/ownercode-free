#!/usr/bin/env node
// The Ownercode live-data guard: a Claude Code PreToolUse hook on the Bash and PowerShell tools.
//
// It stops one kind of mistake, the one with no undo for a business: wiping live data or a live
// service on Cloudflare. A wrangler delete, a D1 time-travel restore, and SQL on the live database
// that drops or empties a table (DROP, TRUNCATE, DELETE or UPDATE with no WHERE). A deploy, a
// rollback, a secret put, a remote migration and a storage upload pass: each has a way back.
//
// Everything else the older guards did (skipped git hooks, reset, discarded work, merge shortcuts,
// secret files, stopping programs, global git settings, edited migrations) is now Claude Code's own
// job: its auto mode blocks destructive and irreversible actions and leaked secrets
// (https://code.claude.com/docs/en/auto-mode-config). The kit owner cut them on 2026-12-20.
//
// A block is exit 2 with the reason on stderr. The guard never asks.
// Off switch: OWNERCODE_GUARDS=off in the environment Claude Code starts in.
// Owner override for one command: BYPASS_CLOUD_GUARD=1 at the very start of the command, only after
// the owner said yes to that exact command.
//
// Limits: it reads command text, so it stops a mistake, not an agent that works to get past it.
//
//   node guards.mjs          the hook (stdin: the tool call as JSON)

import { readFileSync, existsSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const GUARDS = {
  cloud: { bypass: 'BYPASS_CLOUD_GUARD', advice: 'This destroys live data or a live service, with no way back. Tell the owner what you want to run and why.' },
};

// Split a command into simple commands at unquoted ; & | and new lines. Quotes are removed from
// each word; a quoted word that holds a command of its own (bash -c "npx wrangler ...") is split too.
export function segments(command, depth = 0) {
  const out = [];
  let words = [], w = '', inWord = false;
  const endWord = () => { if (inWord) words.push(w); w = ''; inWord = false; };
  const endSeg = () => { endWord(); if (words.length) out.push(words); words = []; };
  const s = String(command);
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'" || c === '"') {
      const close = s.indexOf(c, i + 1);
      const end = close < 0 ? s.length : close;
      w += s.slice(i + 1, end); inWord = true; i = end; continue;
    }
    if (c === '\\' && i + 1 < s.length) { w += s[i + 1]; inWord = true; i++; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { endWord(); continue; }
    if (c === '\n' || c === ';' || c === '&' || c === '|' || c === '(' || c === ')' || c === '`') { endSeg(); continue; }
    w += c; inWord = true;
  }
  endSeg();
  const shell = (w) => /^(bash|sh|zsh|dash|pwsh|powershell|cmd)(\.exe)?$/i.test(String(w).split(/[\\/]/).pop());
  if (depth < 3) for (const seg of [...out]) if (seg.some(shell)) for (const word of seg) if (/\bwrangler\b/.test(word) && /\s/.test(word)) out.push(...segments(word, depth + 1));
  return out;
}

const has = (args, ...flags) => args.some((a) => flags.includes(a) || flags.some((f) => a.startsWith(f + '=')));

// SQL that drops or empties a table: DROP, TRUNCATE, or DELETE / UPDATE with no WHERE.
export const wipes = (sql) => sql.replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ').split(';').some((st) =>
  /\bdrop\s+(table|index|view|trigger|column|database|schema)\b|\btruncate\b/i.test(st)
  || (/\bdelete\s+from\b|\bupdate\s+\S+\s+set\b/i.test(st) && !/\bwhere\b/i.test(st)));

function checkWrangler(args, cwd) {
  const sub = [];
  for (const a of args) { if (a.startsWith('-')) break; sub.push(a.toLowerCase()); }
  const value = (flag) => { const k = args.indexOf(flag); if (k >= 0) return args[k + 1]; const e = args.find((a) => a.startsWith(flag + '=')); return e ? e.slice(flag.length + 1) : undefined; };
  const remote = has(args, '--remote') && !args.includes('--remote=false');
  // Not live: a delete in the local copy of a store (--local), and a delete of one old Pages
  // deployment (Cloudflare refuses the live one without --force; the code stays in git).
  const localStore = ['r2', 'kv'].includes(sub[0]) && ['object', 'key', 'bulk'].includes(sub[1]) && has(args, '--local') && !remote;
  const oldDeployment = sub[0] === 'pages' && sub[1] === 'deployment' && sub[2] === 'delete' && !has(args, '--force', '-f');
  if (sub.slice(0, 4).includes('delete') && !localStore && !oldDeployment) return 'this deletes something on Cloudflare for good.';
  if (sub.includes('time-travel') && sub.includes('restore')) return 'this rolls the live database back and overwrites what changed since.';
  if (sub[0] === 'd1' && sub[1] === 'execute' && remote) {
    let sql = value('--command') ?? '';
    const file = value('--file');
    if (file !== undefined) { const p = resolve(cwd, file); if (existsSync(p)) { try { sql += ';' + readFileSync(p, 'utf8'); } catch {} } }
    if (wipes(sql)) return 'this wipes rows or tables in the live database (DROP, TRUNCATE, or DELETE / UPDATE with no WHERE).';
  }
  return null;
}

// The verdict for one command: null (let it through) or { guard, reason }.
export function analyze(command, cwd = process.cwd()) {
  if (/^\s*BYPASS_CLOUD_GUARD=1\s/.test(String(command))) return null;
  for (const words of segments(command)) {
    const k = words.findIndex((w) => /(^|[\\/])wrangler(\.cmd|\.exe)?$/i.test(w));
    if (k < 0) continue;
    const reason = checkWrangler(words.slice(k + 1), cwd);
    if (reason) return { guard: 'cloud', reason };
  }
  return null;
}

export function message(r) {
  const g = GUARDS[r.guard];
  return `BLOCK: ${r.reason} (Ownercode live-data guard)\n${g.advice}\n` +
    `If the owner said yes to this exact command, re-run it as:\n    ${g.bypass}=1 <the same command>\n` +
    'The prefix must be the very first thing in the command. Do NOT add it on your own.';
}

function main() {
  if (process.env.OWNERCODE_GUARDS === 'off') process.exit(0);
  let input = {};
  try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch {}
  let command = input.tool_input?.command;
  if (Array.isArray(command)) command = command.join(' ');
  if (typeof command !== 'string' || !command.trim()) process.exit(0);
  const r = analyze(command, input.cwd || process.cwd());
  if (!r) process.exit(0);
  process.stderr.write(message(r) + '\n');
  process.exit(2);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
