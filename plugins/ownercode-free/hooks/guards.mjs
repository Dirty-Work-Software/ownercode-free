#!/usr/bin/env node
// The Ownercode safety guards. One copy, for Claude Code and for Codex.
//
//   node guards.mjs           Claude Code PreToolUse hook (hooks.json, Bash and PowerShell)
//   node guards.mjs --codex   Codex PreToolUse hook (codex-hooks.json)
//
// Each tool hands the hook the shell command the agent is about to run, as JSON on stdin. The
// guards stop only what has no undo or skips a machine check: unsaved or uncommitted work, deleted
// history, destroyed live data, a secret shown or committed, skipped git hooks, an --admin merge,
// another session's program, git settings for the whole computer, an edit of an applied
// migration. Push, pull request, merge, deploy, rollback, a live migration and storing a secret
// are routine: git or the host keeps a way back, so they pass.
//
// The guard never asks. Every verdict is allow, or block with a safe way named. Claude Code: a
// block is exit 2 with the reason on stderr. Codex: a "deny" (see main).
//
// Off switch for all of them: OWNERCODE_GUARDS=off in the environment the tool starts in. For a
// computer whose owner runs another guard. With it set, this hook lets every command through.
// Off for one repo: a committed .ownercode/own-guards file whose first line names where that
// repo's own guards live (see ownGuards below).
//
// The nine guards, each with its own owner override. The agent adds the
// prefix only after the owner said yes to that exact command.
//   no-verify   skipping git hooks                     BYPASS_NO_VERIFY_GUARD=1
//   reset       reset --hard, checkout -f on edits      BYPASS_RESET_GUARD=1
//   discard     deleting work git cannot bring back     BYPASS_DISCARD_GUARD=1
//   pr-merge    a merge that skips a check: --admin,    BYPASS_PR_MERGE_GUARD=1
//               gh api, or a plain gh pr merge where ship.json names gates or checks
//   secret      reading or committing a secret file     BYPASS_SECRET_GUARD=1
//   cloud       deleting on Cloudflare, a time-travel   BYPASS_CLOUD_GUARD=1
//               restore, SQL that wipes live rows or tables
//   process     stopping programs by name, or another   BYPASS_PROCESS_GUARD=1
//               project's program by its number
//   global-config  git config for the whole computer   BYPASS_GLOBAL_CONFIG_GUARD=1
//   migration   committing an edit to a committed       BYPASS_MIGRATION_GUARD=1
//               (so applied) database migration
//
// A command can hide another one: `bash -c "..."`, `node -e "execSync('...')"`,
// `pnpm exec git ...`, a full path to git, `cd sub && ...`, a package script.
// So every quoted string is read as a command too, and `pnpm run x` is read
// from package.json. Commit messages and pull request text are dropped first,
// so a message that mentions a command is not mistaken for it.
//
// A node or python script that never starts a program (no child_process,
// subprocess, exec, spawn, eval ...) runs no command. Its words are checked
// only for opening a secret file, and its text strings with spaces in them are
// prose. So a script that writes deploy: 'wrangler deploy' into package.json
// is not read as a deploy. A script that can start a program is read in full.
//
// A grep or rg pattern is text to look for, not a file: grep -iE "\.env|key"
// opens nothing. The files after the pattern still count.
//
// Limits: the guards read command text, so they stop a mistake, not an agent that works to get
// past them. A script file the agent wrote and then runs, a gh alias, or quotes and escapes that
// the shell reads one way and this file another way can hide a command.

import { readFileSync, existsSync, readdirSync, realpathSync } from 'node:fs';
import { join, dirname, resolve, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const GUARDS = {
  'no-verify': { bypass: 'BYPASS_NO_VERIFY_GUARD', advice: 'Git hooks are the project\'s safety floor. Fix what the hook reports instead of skipping it.' },
  reset: { bypass: 'BYPASS_RESET_GUARD', advice: 'Keep the edits: git stash push -m "why", or commit them first (on a branch if they are not ready).' },
  discard: { bypass: 'BYPASS_DISCARD_GUARD', advice: 'Keep it recoverable: git stash push -m "why", delete only branches whose work is kept elsewhere (merged, pushed, or squash-merged into the current branch), name the ignored build folder for git clean, or push normally.' },
  'pr-merge': { bypass: 'BYPASS_PR_MERGE_GUARD', advice: 'Merge with the ship skill, or with gh pr merge and no --admin.' },
  secret: { bypass: 'BYPASS_SECRET_GUARD', advice: 'Never read, print or commit a secret file. To make a local secret, run: node .ownercode/dev-secret.mjs NAME. For a real key, click the company\'s Copy button yourself when you can find it without the key showing, or the owner clicks Copy and says copied; then run: node .ownercode/dev-secret.mjs NAME --paste. To unstage: git restore --staged <file>.' },
  cloud: { bypass: 'BYPASS_CLOUD_GUARD', advice: 'This destroys live data or a live service, with no way back. Tell the owner what you want to run and why.' },
  process: { bypass: 'BYPASS_PROCESS_GUARD', advice: 'Stop only a process ID that runs from this project (kill <PID>; in Git Bash taskkill //T //F //PID <PID>; Stop-Process -Id <PID>). A program from another folder belongs to another project or another AI session: tell the owner what holds the port, and use a different port instead.' },
  migration: { bypass: 'BYPASS_MIGRATION_GUARD', advice: 'A committed migration has already run on this computer\'s database, and maybe on the live one. An edit to it never reaches a database that ran it. Set the edit aside, which also puts the file back as it was: git stash push -m "why" -- <the migration file>. Then put the change in a new migration with the next free number, and run pnpm run db:migrate.' },
  'global-config': { bypass: 'BYPASS_GLOBAL_CONFIG_GUARD', advice: 'This changes git for every project on this computer, not only this one. Use a setting for this project only (git config without --global, or git -c name=value <command>). If it is a sandbox limit, say so: the owner\'s install is fine.' },
};

// ---------- reading a command ----------

const OPS = new Set([';', '&', '|', '(', ')', '`', '{', '}']);
const SHELLS = /^(bash|sh|zsh|dash|pwsh|powershell|cmd)$/;
const SCRIPTS = /^(node|python3?|py|deno|bun)$/;
// What a script needs to start another program. A script with any of it is read in full.
const SPAWN = /child_process|subprocess|__import__|process\.binding|spawn|\bpty\b|\b(exec\w*|fork|system|popen)\s*\(|Deno\.(run|Command)|Bun\.(spawn|\$)|\beval\s*\(|new Function|\bimport\s*\(|require\s*\(\s*[^'"\s)]/i;
// Python '''text''' (not f'''...''', which runs code in {}) is file content, not code.
const startsProgram = (code) => SPAWN.test(String(code).replace(/(?<![A-Za-z])('''|""")[\s\S]*?\1/g, ''));

// Split a command into simple commands ("segments") of words, the way a shell
// would: quotes removed, split at ; & | ( ) $( and new lines. Each quoted word
// that could hold a command is split again, so nested commands are seen.
// inert: the text is a script that starts no program (see the header).
export function segments(command, depth = 0, inert = false) {
  const out = [], extra = [];
  let words = [], quoted = [], live = [], w = '', inWord = false, wasQuoted = false, isData = false, isLive = false;
  let heredocs = [];
  const endWord = () => { if (inWord) { words.push(w); quoted.push(isData ? 'data' : wasQuoted); live.push(isLive); } w = ''; inWord = false; wasQuoted = false; isData = false; isLive = false; };
  const endSeg = () => { endWord(); if (words.length) out.push({ words, quoted, live }); words = []; quoted = []; live = []; };
  const nest = (text, inertToo, printed = false) => segments(noComments(text), depth + 1, inert || inertToo).map((x) => ({ ...x, nested: true, printed: x.printed || printed }));
  const s = String(command);
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\n') {
      const heads = heredocs; heredocs = [];
      const seg = { words, quoted };
      endSeg();
      // A here-document body is data (a commit message, a file being written),
      // unless it is fed to a shell.
      for (const h of heads) {
        const end = s.indexOf(`\n${h.tag}\n`, i) >= 0 ? s.indexOf(`\n${h.tag}\n`, i) : (s.endsWith(`\n${h.tag}`) ? s.length - h.tag.length - 1 : s.length);
        const body = s.slice(i + 1, end + 1);
        if (h.shell && depth < 4) extra.push(...segments(body, depth + 1, inert).map((x) => ({ ...x, nested: true })));
        // python - <<'EOF' runs the body as a script. With <<EOF (tag not quoted) the shell runs $( ) and ` ` in it first.
        if (h.script && depth < 4) extra.push(...nest(body, !startsProgram(body) && (h.quotedTag || !/\$\(|`/.test(body))));
        i = Math.min(s.length, end + h.tag.length + 1);
      }
      void seg;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') { endWord(); continue; }
    // In script code a comma ends a value: exec('npx wrangler deploy', {...}).
    if (c === ',' && depth > 0) { endWord(); continue; }
    if (c === '\\' && i + 1 < s.length) {
      const n = s[i + 1];
      if (n === '\n') { i++; continue; }
      inWord = true;
      if (/[A-Za-z0-9._]/.test(n)) { w += c; continue; } // a Windows path, C:\Program Files
      w += n; i++; continue;
    }
    // A python '''...''' or """...""" string in script code is one piece of text.
    if ((c === "'" || c === '"') && depth > 0 && s.startsWith(c.repeat(3), i)) {
      const close = s.indexOf(c.repeat(3), i + 3);
      const end = close < 0 ? s.length : close;
      w += s.slice(i + 3, end); inWord = true; wasQuoted = true; i = end + 2; continue;
    }
    if (c === "'" || c === '"') {
      const close = c === "'" ? s.indexOf("'", i + 1) : findDoubleClose(s, i + 1);
      const end = close < 0 ? s.length : close;
      let body = s.slice(i + 1, end);
      if (c === '"') { body = body.replace(/\\(["\\$`])/g, '$1'); if (/\$\(|`/.test(body)) isLive = true; } // the shell runs these
      // Inside a script, a string after a colon is a value in an object, such as a
      // package.json script being written to the file: data, not a command it runs.
      if (depth > 0 && /(^|[^:]):[ \t]*$/.test(s.slice(Math.max(0, i - 40), i))) isData = true;
      w += body; inWord = true; wasQuoted = true; i = end; continue;
    }
    if (c === '$' && s[i + 1] === '(') { endSeg(); i++; continue; }
    if (c === '<' && s[i + 1] === '<' && s[i + 2] !== '<') {
      const m = s.slice(i).match(/^<<-?\s*(['"]?)([A-Za-z_][\w-]*)\1/);
      if (m) {
        endWord();
        heredocs.push({ tag: m[2], shell: SHELLS.test(cmdWord(words)), script: SCRIPTS.test(cmdWord(words)), quotedTag: !!m[1] });
        i += m[0].length - 1; continue;
      }
    }
    if (c === '>' || c === '<') { endWord(); words.push(c); quoted.push(false); continue; }
    if (OPS.has(c)) { endSeg(); continue; }
    w += c; inWord = true;
  }
  endSeg();
  // Nested commands: bash -c "...", node -e "execSync('...')", "$(...)".
  // opens: the words the secret guard reads. A word that is read again as
  // nested commands is judged there, not as one long file name.
  const all = [];
  for (const seg of out) {
    const words = dropMessages(seg);
    const c = cmdWord(seg.words);
    const skip = new Set(), nested = [];
    // Text that echo prints names a file but opens nothing, unless it runs a command
    // inside ("$(cat .env)"). Only the secret guard skips it: echo "..." | bash still counts.
    const prints = ['echo', 'printf', 'write-output', 'write-host'].includes(c);
    const pattern = GREPS[c] ? grepPattern(seg.words, GREPS[c]) : -1;
    // jq and npm pkg set only write text; they start no program.
    const writesOnly = c === 'jq' || (['npm', 'pnpm', 'yarn'].includes(c) && seg.words[seg.words.findIndex((x) => !isAssign(x)) + 1] === 'pkg');
    seg.words.forEach((word, k) => {
      const runs = /\$\(|`/.test(word);
      if (k === pattern && !runs) { skip.add(k); return; }
      if (!words.includes(word)) return;
      if (inert && seg.quoted[k] && /\s/.test(word) && !isSecretPath(word.trim())) { skip.add(k); return; } // prose
      if (seg.quoted[k] !== true || !/[\s;&|()`$]/.test(word) || depth >= 4) return;
      skip.add(k);
      const script = SCRIPTS.test(c) && !seg.live[k] && !startsProgram(word);
      nested.push(...nest(word, script || writesOnly, prints && !runs));
    });
    const opens = dropMessages({ words: seg.words.filter((_, k) => !skip.has(k)), quoted: seg.quoted.filter((_, k) => !skip.has(k)) });
    all.push({ words, opens, nested: depth > 0, inert }, ...nested);
  }
  return all.concat(extra);
}

// grep and rg: the first word that is not an option is the pattern, unless -e
// or -f gives it (then there is none to skip). The options that take a value
// differ per tool: grep -E takes none, rg -E takes one.
const GREPS = { grep: 'mABCdD', egrep: 'mABCdD', fgrep: 'mABCdD', rg: 'mABCdgtTjMEr' };
const GREP_LONG = /^--(max-count|after-context|before-context|context|devices|directories|glob|iglob|type|type-not|threads|max-columns|encoding|replace|max-depth|include|exclude|exclude-dir|label)$/;
function grepPattern(words, takesValue) {
  for (let k = words.findIndex((w) => !isAssign(w)) + 1; k < words.length; k++) {
    const w = words[k];
    if (w === '--') return k + 1 < words.length ? k + 1 : -1;
    if (/^--(regexp|file)(=|$)/.test(w)) return -1;
    if (w.startsWith('--')) { if (GREP_LONG.test(w)) k++; continue; }
    if (/^-[a-zA-Z]/.test(w)) {
      for (let j = 1; j < w.length; j++) {
        if ('ef'.includes(w[j])) return -1;
        if (takesValue.includes(w[j])) { if (j === w.length - 1) k++; break; }
      }
      continue;
    }
    if (w === '>' || w === '<') { k++; continue; }
    return k;
  }
  return -1;
}

// A comment in a script or in text being written (// or # at the start of a word,
// then a space, to the end of the line) runs nothing, so it names no command and
// opens no file.
const noComments = (t) => String(t).replace(/(^|[ \t|;&(){}])(\/\/|#)[ \t][^\n]*/g, '$1');

function findDoubleClose(s, from) {
  for (let i = from; i < s.length; i++) {
    if (s[i] === '\\') { i++; continue; }
    if (s[i] === '"') return i;
  }
  return -1;
}

// Commit messages, pull request titles and bodies are text, not commands.
function dropMessages({ words, quoted }) {
  const out = [];
  for (let k = 0; k < words.length; k++) {
    const w = words[k];
    if (/^(-[a-zA-Z]*m|--message|-b|--body|-t|--title|--notes|--subject)$/.test(w) && k + 1 < words.length) { out.push(w); k++; continue; }
    if (/^(--message|--body|--title|--notes|--subject)=/.test(w)) { out.push(w.split('=')[0]); continue; }
    if (quoted[k] && /^-m\S/.test(w)) { out.push('-m'); continue; }
    out.push(w);
  }
  return out;
}

const base = (w) => basename(String(w).replace(/\\/g, '/')).toLowerCase().replace(/\.(exe|cmd)$/, '');
const isAssign = (w) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(w);
function cmdWord(words) {
  const k = words.findIndex((w) => !isAssign(w));
  return k < 0 ? '' : base(words[k]);
}
const shortFlags = (args) => args.filter((a) => /^-[a-zA-Z]+$/.test(a)).join('');
const has = (args, ...names) => args.some((a) => names.includes(a) || names.some((n) => n.startsWith('--') && a.startsWith(n + '=')));

function toPath(p) {
  // Git Bash writes C:\x as /c/x.
  if (process.platform === 'win32') { const m = String(p).match(/^\/([a-zA-Z])(\/.*|$)/); if (m) return `${m[1]}:${m[2] || '/'}`; }
  return String(p);
}

function git(dir, args) {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true });
  return { status: r.status, out: r.stdout || '' };
}
const dirtyTracked = (dir) => git(dir, ['status', '--porcelain', '--untracked-files=no']).out.trim() !== '';
function pathsDirty(dir, paths) {
  if (!paths.length) return false;
  const r = git(dir, ['diff', '--quiet', 'HEAD', '--', ...paths]);
  if (r.status === 1) return true;
  if (r.status !== 0) return git(dir, ['diff', '--quiet', '--', ...paths]).status === 1; // no commit yet
  return false;
}

// git branch -D takes no work away when another branch, tag or GitHub copy holds the branch's last
// commit, or when a merge of it into the current branch would change nothing (the branch was
// squash-merged, so git branch -d refuses it). Anything git cannot answer counts as not kept.
// Names are compared with no case (Windows finds refs/heads/WIP for wip). When the same command
// line pushes, a GitHub copy does not count: the push may delete it (git push origin --delete x).
function branchKept(dir, name, going, pushes) {
  const tip = git(dir, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + name + '^{commit}']).out.trim();
  if (!tip) return false;
  const gone = going.map((n) => ('refs/heads/' + n).toLowerCase());
  const holder = (r) => r && !gone.includes(r.toLowerCase()) && !(pushes && r.startsWith('refs/remotes/'));
  if (git(dir, ['for-each-ref', '--contains', tip, '--format=%(refname)']).out.split('\n').some((r) => holder(r.trim()))) return true;
  const head = git(dir, ['rev-parse', '--verify', '--quiet', 'HEAD^{tree}']).out.trim();
  const merged = git(dir, ['merge-tree', '--write-tree', 'HEAD', tip]);
  return head !== '' && merged.status === 0 && merged.out.trim().split('\n')[0] === head;
}
// git clean on named paths that .gitignore keeps out (dist, a cache) deletes only what a build
// makes again. Every named path must be ignored, with no pattern in it, and git must list no file
// under them that is untracked and not ignored, and no secret file or customer data.
function onlyIgnored(dir, paths) {
  if (!paths.length) return false;
  if (!paths.every((p) => !/[*?[\]:]/.test(p) && !/^[.\/\\]*$/.test(p) && !isSecretPath(p) && !DATA_FILE.test(p) && !DATA_FILE.test(p + '/') && git(dir, ['check-ignore', '-q', '--', p]).status === 0)) return false;
  const loose = git(dir, ['ls-files', '-o', '--exclude-standard', '--', ...paths]);
  if (loose.status !== 0 || loose.out.trim()) return false;
  const ignored = git(dir, ['ls-files', '-o', '-i', '--exclude-standard', '--', ...paths]);
  return ignored.status === 0 && !ignored.out.split('\n').some((f) => f.trim() && (isSecretPath(f.trim()) || DATA_FILE.test(f.trim()) || /(^|\/)(secrets?|keys?|credentials|private|certs?)\//i.test(f.trim())));
}

// ---------- what counts as a secret or customer data ----------

const TEMPLATE = /\.(example|sample|template)$/i;
const SECRET_FILE = /(^|[\/\\])(\.env(\.[\w.-]+)?|\.dev\.vars(\.[\w.-]+)?|[\w.-]*(credentials|service-account)[\w.-]*\.json|[\w.-]+\.pem|id_(rsa|ed25519|ecdsa))$/i;
const SECRET_IN_TEXT = /(?:^|[\s'"`(=,:@\/\\])(\.env(?:\.[\w-]+)*|\.dev\.vars(?:\.[\w-]+)*|[\w.-]*(?:credentials|service-account)[\w.-]*\.json)(?=$|[\s'"`),;:\/\\])/gi;
const MIGRATION = /(^|\/)migrations\/[^/]+\.sql$/i;
const DATA_FILE = /(^|[\/\\])imports[\/\\]|\.(csv|tsv|xlsx|xls)$/i;
export const isSecretPath = (p) => SECRET_FILE.test(p) && !TEMPLATE.test(p);
// Commands that only name a file, never open it.
const NAMES_ONLY = new Set(['git', 'ls', 'dir', 'test', '[', '[[', 'echo', 'printf', 'test-path', 'touch', 'write-output', 'write-host']);

// ---------- the guards, one simple command at a time ----------

function checkGit(words, i, ctx, found) {
  let j = i + 1, dirArg = null, otherRepo = /\bGIT_(DIR|WORK_TREE)=/.test(ctx.text || '');
  const config = [];
  while (j < words.length && words[j].startsWith('-')) {
    const w = words[j];
    if (/^--(git-dir|work-tree)/.test(w)) otherRepo = true;
    if (w === '-C') { dirArg = words[j + 1]; j += 2; continue; }
    if (w === '-c') { config.push(words[j + 1] || ''); j += 2; continue; }
    if (/^--(git-dir|work-tree|namespace|exec-path|config-env)$/.test(w)) { j += 2; continue; }
    j++;
  }
  const sub = words[j] || '';
  const args = words.slice(j + 1);
  const dir = dirArg ? resolve(ctx.cwd, toPath(dirArg)) : ctx.cwd;
  const flags = shortFlags(args);
  const block = (guard, reason) => found.push({ guard, decision: 'block', reason });
  const positional = (valueFlags = []) => {
    const p = [];
    for (let k = 0; k < args.length; k++) {
      const a = args[k];
      if (a === '--') { p.push(...args.slice(k + 1)); break; }
      if (valueFlags.includes(a)) { k++; continue; }
      if (!a.startsWith('-') && a !== '>' && a !== '<') p.push(a);
    }
    return p;
  };

  // no-verify
  if (config.some((c) => /^alias\./i.test(c))) block('no-verify', 'a git alias set with -c can hide any command, including one that skips hooks.');
  // A hooks folder of the project's own is fine. /dev/null, or a folder with no hooks, switches them off.
  const realHooks = (p) => { try { return readdirSync(resolve(dir, toPath(p))).length > 0; } catch { return false; } };
  if (config.some((c) => /^core\.hookspath=/i.test(c) && !realHooks(c.slice(c.indexOf('=') + 1)))) block('no-verify', 'core.hooksPath switches the project\'s git hooks off.');
  if ((sub === 'commit' || sub === 'push') && args.some((a) => /^--no-veri/.test(a))) block('no-verify', '--no-verify skips the project\'s git hooks.');
  if (sub === 'commit' && /n/.test(flags)) block('no-verify', 'git commit -n is the short form of --no-verify.');
  if (sub === 'config' && args.some((a) => /^core\.hookspath$/i.test(a)) && !has(args, '--get', '--get-all', '--unset', '--unset-all', '--list', '-l')) {
    const k = args.findIndex((a) => /^core\.hookspath$/i.test(a));
    if (args[k + 1] !== undefined && !realHooks(args[k + 1])) block('no-verify', 'changing core.hooksPath switches the project\'s git hooks off.');
  }
  if (ctx.husky) block('no-verify', 'HUSKY=0 switches the project\'s git hooks off.');

  // global-config: a write to the computer's git settings, not this project's.
  if (sub === 'config' && has(args, '--global', '--system') && configWrites(args)) {
    block('global-config', `git config ${has(args, '--system') ? '--system' : '--global'} changes git for every project on this computer.`);
  }

  // reset: commands that overwrite unsaved edits to tracked files
  const overwrites = (sub === 'reset' && has(args, '--hard'))
    || (sub === 'checkout' && (has(args, '--force') || /f/.test(flags)))
    || (sub === 'switch' && (has(args, '--force', '--discard-changes') || /f/.test(flags)));
  if (overwrites && !ctx.stashed && dirtyTracked(dir)) block('reset', `git ${sub} would overwrite unsaved edits to tracked files.`);

  // discard
  if (sub === 'branch' && (/D/.test(flags) || ((has(args, '--delete') || /d/.test(flags)) && (has(args, '--force') || /f/.test(flags))))) {
    const names = positional();
    const pushes = /\bpush\b/.test(ctx.text || '');
    if (otherRepo || /r/.test(flags) || has(args, '--remotes') || !names.length || !names.every((n) => branchKept(dir, n, names, pushes))) block('discard', 'git branch -D force-deletes a branch even if its work was never merged.');
  }
  if (sub === 'restore' && !((has(args, '--staged') || /S/.test(flags)) && !(has(args, '--worktree') || /W/.test(flags)))) {
    const paths = positional(['-s', '--source']);
    if (!paths.length || pathsDirty(dir, paths)) block('discard', 'git restore would throw away unsaved edits to those files.');
  }
  if (sub === 'checkout' && !overwrites) {
    const k = args.indexOf('--');
    const paths = k >= 0 ? args.slice(k + 1) : positional(['-b', '-B', '--orphan', '--conflict']);
    if (pathsDirty(dir, paths)) block('discard', 'git checkout <file> would throw away unsaved edits to that file.');
  }
  if (sub === 'rm' && (has(args, '--force') || /f/.test(flags)) && !has(args, '--cached') && pathsDirty(dir, positional())) block('discard', 'git rm -f deletes files that have unsaved edits.');
  if (sub === 'clean' && !has(args, '--dry-run') && !/n/.test(flags) && (has(args, '--force') || /f/.test(flags) || config.some((c) => /^clean\.requireforce=false$/i.test(c))) && (otherRepo || !onlyIgnored(dir, positional(['-e', '--exclude'])))) block('discard', 'git clean -f deletes files that git has never saved, for good.');
  if (sub === 'stash' && ['drop', 'clear'].includes(args[0])) block('discard', 'git stash drop and clear delete work that was set aside to keep it safe.');
  if (sub === 'worktree' && args[0] === 'remove' && (has(args, '--force') || /f/.test(flags))) block('discard', 'git worktree remove --force deletes the folder with its unsaved work.');
  if (sub === 'update-ref' && has(args, '-d')) block('discard', 'git update-ref -d deletes a branch with no safety check.');
  if (sub === 'reflog' && args[0] === 'expire') block('discard', 'expiring the reflog deletes the last record of lost commits.');
  if (sub === 'gc' && args.some((a) => /^--prune/.test(a))) block('discard', 'git gc --prune deletes lost commits for good.');
  if (sub === 'push') checkPush(args, dir, block);
  if (sub === 'stash' && !['drop', 'clear', 'list', 'show', 'pop', 'apply'].includes(args[0])) ctx.stashed = true;

  // secret
  if (sub === 'add' && !has(args, '--dry-run') && !/n/.test(flags) && !has(args, '--patch', '--interactive', '--edit') && !/[pie]/.test(flags)) {
    const r = git(dir, ['add', '--dry-run', ...args]);
    const files = [...r.out.matchAll(/^add '(.*)'$/gm)].map((m) => m[1]);
    const secret = files.filter(isSecretPath);
    const forced = has(args, '--force') || /f/.test(flags);
    const data = forced ? files.filter((f) => DATA_FILE.test(f)) : [];
    if (secret.length) block('secret', `git add would stage secret files: ${secret.slice(0, 3).join(', ')}.`);
    else if (data.length) block('secret', `git add -f would stage customer data that .gitignore keeps out: ${data.slice(0, 3).join(', ')}.`);
  }
  if (sub === 'commit') {
    let files = git(dir, ['diff', '--cached', '--name-only']).out.split('\n');
    if (has(args, '--all') || /a/.test(flags)) files = files.concat(git(dir, ['diff', '--name-only']).out.split('\n'));
    files = files.concat(positional(['-F', '-C', '-c', '-t', '--author', '--date']));
    const secret = [...new Set(files.filter((f) => f && isSecretPath(f)))];
    if (secret.length) block('secret', `this commit would include secret files: ${secret.slice(0, 3).join(', ')}.`);
    // migration: a committed migration file changed, deleted or renamed. With
    // -a or paths, git commits the working copy, so compare that too.
    const paths = positional(['-F', '-C', '-c', '-t', '--author', '--date']);
    const worktree = has(args, '--all') || /a/.test(flags) || paths.length;
    const changed = git(dir, ['diff', '--cached', '--name-status', '--diff-filter=MDR', 'HEAD']).out
      + (worktree ? git(dir, ['diff', '--name-status', '--diff-filter=MDR', 'HEAD', '--', ...paths]).out : '');
    const edited = [...new Set(changed.split('\n').map((l) => l.split('\t')[1]).filter((f) => f && MIGRATION.test(f)))];
    if (edited.length) block('migration', `this commit changes a migration that is already committed: ${edited.slice(0, 3).join(', ')}.`);
  }
}

// `git config` reads with one name and writes with a name and a value, or
// with a write flag. Git 2.46 added subcommands (get, list, set, unset, ...).
function configWrites(args) {
  const verb = args.find((a) => !a.startsWith('-'));
  if (['get', 'list'].includes(verb)) return false;
  if (['set', 'unset', 'rename-section', 'remove-section', 'edit'].includes(verb)) return true;
  if (has(args, '--add', '--unset', '--unset-all', '--replace-all', '--rename-section', '--remove-section', '--edit', '-e')) return true;
  if (has(args, '--get', '--get-all', '--get-regexp', '--get-urlmatch', '--get-color', '--get-colorbool', '--list', '-l')) return false;
  const values = ['--type', '--default', '--file', '-f', '--blob', '--comment'];
  const names = [];
  for (let k = 0; k < args.length; k++) {
    if (values.includes(args[k])) { k++; continue; }
    if (!args[k].startsWith('-') && args[k] !== '>' && args[k] !== '<') names.push(args[k]);
  }
  return names.length >= 2;
}

const PROTECTED = /^(refs\/heads\/)?(main|master)$/;
function checkPush(args, dir, block) {
  let force = false, del = false, mirror = false, all = false;
  const pos = [];
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (a === '--') { pos.push(...args.slice(k + 1)); break; }
    if (/^--force(-with-lease)?(=|$)/.test(a)) force = true;
    else if (a === '--mirror') mirror = true;
    else if (a === '--delete') del = true;
    else if (a === '--all' || a === '--branches') all = true;
    else if (['-o', '--push-option', '--repo', '--receive-pack', '--exec'].includes(a)) k++;
    else if (/^-[a-zA-Z]+$/.test(a)) { if (a.includes('f')) force = true; if (a.includes('d')) del = true; }
    else if (!a.startsWith('-')) pos.push(a);
  }
  if (mirror) return block('discard', 'git push --mirror can overwrite or delete every branch on GitHub.');
  const current = () => git(dir, ['branch', '--show-current']).out.trim();
  const specs = pos.slice(1);
  if (!specs.length) {
    if ((force && PROTECTED.test(current())) || (force && all)) block('discard', 'a force push to main overwrites its saved history on GitHub.');
    return;
  }
  for (const spec of specs) {
    const plus = spec.startsWith('+');
    const s = spec.replace(/^\+/, '');
    const [src, dst] = s.includes(':') ? [s.slice(0, s.indexOf(':')), s.slice(s.indexOf(':') + 1)] : [s, s];
    const target = dst === 'HEAD' ? current() : dst;
    if (!PROTECTED.test(target)) continue;
    if (del || (s.includes(':') && src === '')) return block('discard', 'deleting main on GitHub deletes the project\'s saved history.');
    if (force || plus) return block('discard', 'a force push to main overwrites its saved history on GitHub.');
  }
}

// pr-merge. A merge is routine: git keeps the history, so it is undone by a revert. Three merges
// skip a machine check and stay blocked: --admin (it skips the repository's rules and checks),
// a gh api merge, and a plain gh pr merge in a project whose ship.json names gates or checks.
// A gh pr merge with a $, a backtick or a backslash is blocked too: such a word can hide --admin.
function checkGh(words, i, ctx, found) {
  const rest = words.slice(i + 1);
  // gh takes -R before and after pr: gh -R o/r pr merge 1, gh pr -R o/r merge 1.
  const sub = [];
  for (let k = 0; k < rest.length && sub.length < 2; k++) {
    if (['-R', '--repo'].includes(rest[k])) k++;
    else if (!rest[k].startsWith('-')) sub.push(rest[k]);
  }
  const block = (reason, advice) => found.push({ guard: 'pr-merge', decision: 'block', reason, advice });
  const apiMerge = sub[0] === 'api' && rest.some((w) => /pulls\/[^\/\s]+\/merge|mergePullRequest/.test(w));
  if (ctx.live && ((sub[0] === 'pr' && sub[1] === 'merge') || apiMerge)) found.push({ guard: 'live' });
  if (sub[0] === 'pr' && sub[1] === 'merge') {
    // A word the shell expands (a variable, a backtick, an escape) can hide --admin; the guard reads only plain text.
    const raw = (ctx.text.match(/\bgh\b[^;&|\n]*\bmerge\b[^;&|\n]*/) || [''])[0];
    if (/[\\$`]/.test(raw) || rest.some((w) => /[\\$`]/.test(w))) block('this gh pr merge has a $, a backtick or a backslash in it, so the guard cannot read what it runs.', 'Write the merge command plainly: gh pr merge <number> with its options spelled out.');
    else if (has(rest, '--admin')) block('gh pr merge --admin skips the repository\'s rules (required reviews and checks).', 'Merge without --admin. If a rule or a check stops the merge, fix its cause.');
    else {
      const why = shipGates(ctx.cwd);
      if (why) block(`.ownercode-pro/ship.json ${why}, and a plain gh pr merge skips them.`, 'Merge with the ship skill; it runs this project\'s gates and waits for its checks.');
    }
  }
  if (apiMerge) block('this gh api call merges a pull request.', 'Use gh pr merge or the ship skill.');
}

// What a project's .ownercode-pro/ship.json (at the root of the repo that holds `cwd`) says about
// a plain merge: why it must go through the ship skill, or null when nothing stops it. A non-empty
// gates or checks list, or a file that is not valid JSON, sends it there. No repo, no file: null.
// Limit: a merge in another repository (-R) reads this repo's file, not that one's.
export function shipGates(cwd) {
  const top = git(cwd, ['rev-parse', '--show-toplevel']);
  if (top.status !== 0 || !top.out.trim()) return null;
  const file = join(toPath(top.out.trim()), '.ownercode-pro', 'ship.json');
  if (!existsSync(file)) return null;
  let cfg;
  try { cfg = JSON.parse(readFileSync(file, 'utf8')); } catch { return 'is not valid JSON'; }
  const named = (v) => v !== undefined && v !== null && !(Array.isArray(v) && v.length === 0);
  const rules = ['gates', 'checks'].filter((k) => named(cfg?.[k]));
  return rules.length ? `names ${rules.join(' and ')}` : null;
}

// cloud. Deploys, rollbacks, secrets, remote migrations and storage writes are routine: each has
// an undo (wrangler rollback, a new secret, the next migration). Only what destroys live data or a
// live service with no way back is blocked: a delete, a time-travel restore, and SQL on the live
// database that drops or empties a table (DROP, TRUNCATE, DELETE or UPDATE with no WHERE).
const wipes = (sql) => sql.replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ').split(';').some((st) =>
  /\bdrop\s+(table|index|view|trigger|column|database|schema)\b|\btruncate\b/i.test(st)
  || (/\bdelete\s+from\b|\bupdate\s+\S+\s+set\b/i.test(st) && !/\bwhere\b/i.test(st)));

function checkWrangler(words, i, ctx, found) {
  const args = words.slice(i + 1);
  const sub = [];
  for (const a of args) { if (a.startsWith('-')) break; sub.push(a.toLowerCase()); }
  const block = (reason) => found.push({ guard: 'cloud', decision: 'block', reason });
  const value = (flag) => { const k = args.indexOf(flag); if (k >= 0) return args[k + 1]; const e = args.find((a) => a.startsWith(flag + '=')); return e ? e.slice(flag.length + 1) : undefined; };
  if (ctx.live && !has(args, '--dry-run')) {
    const remote = has(args, '--remote') && !args.includes('--remote=false');
    const local = has(args, '--local') || args.includes('--remote=false');
    const [a, b, c] = sub;
    if (['deploy', 'publish', 'rollback'].includes(a)
      || (['versions', 'triggers', 'pages'].includes(a) && ['deploy', 'publish'].includes(b))
      || (a === 'secret' && ['put', 'bulk'].includes(b))
      || (a === 'd1' && ((b === 'migrations' && c === 'apply') || b === 'execute') && remote)
      || (['r2', 'kv'].includes(a) && ['object', 'key', 'bulk'].includes(b) && ['put', 'delete'].includes(c) && !local)) found.push({ guard: 'live' });
  }
  // Not live: a delete in the local copy of a store (--local), and a delete of one Pages
  // deployment (Cloudflare refuses the live one without --force; the code stays in git).
  const localStore = ['r2', 'kv'].includes(sub[0]) && ['object', 'key', 'bulk'].includes(sub[1]) && has(args, '--local') && !has(args, '--remote');
  const oldDeployment = sub[0] === 'pages' && sub[1] === 'deployment' && sub[2] === 'delete' && !has(args, '--force', '-f');
  if (sub.slice(0, 4).includes('delete') && !localStore && !oldDeployment) return block('this deletes something on Cloudflare for good.');
  if (sub.includes('time-travel') && sub.includes('restore')) return block('this rolls the live database back and overwrites what changed since.');
  if (sub[0] === 'd1' && sub[1] === 'execute' && has(args, '--remote') && !args.includes('--remote=false')) {
    let sql = value('--command') ?? '';
    const file = value('--file');
    if (file !== undefined) { const p = resolve(ctx.cwd, toPath(file)); if (existsSync(p)) sql += ';' + readFileSync(p, 'utf8'); }
    if (wipes(sql)) block('this wipes rows or tables in the live database (DROP, TRUNCATE, or DELETE / UPDATE with no WHERE).');
  }
}

// A project may wrap wrangler in its own script (node scripts/wrangler.mjs deploy, often behind
// pnpm run cf). A script file named wrangler.*, or one that can start a program and names
// wrangler, is read as wrangler with the same arguments.
function wranglerScript(file, cwd) {
  if (!/\.(m?[jt]s|cjs)$/i.test(file)) return false;
  if (/^wrangler\./i.test(basename(String(file).replace(/\\/g, '/')))) return true;
  try {
    const text = readFileSync(resolve(cwd, toPath(file)), 'utf8');
    return text.length < 1e6 && /\bwrangler\b/.test(text) && startsProgram(text);
  } catch { return false; }
}

// `pnpm run deploy` runs whatever package.json says. Read it. The words after the script name
// go on the end of the script, as the package tool passes them (pnpm run cf deploy --env live).
function scriptFor(words, cwd) {
  const k = words.findIndex((w) => !isAssign(w));
  const tool = base(words[k] || '');
  if (!['pnpm', 'npm', 'yarn', 'bun'].includes(tool)) return null;
  let at = k + 1;
  if (['run', 'run-script'].includes(words[at])) at = words.findIndex((w, j) => j > k + 1 && !w.startsWith('-'));
  else if (tool === 'npm' || ['install', 'add', 'exec', 'dlx', 'i', 'test', 'x'].includes(words[at])) return null;
  const name = at > k ? words[at] : undefined;
  if (!name) return null;
  const rest = [];
  for (const w of words.slice(at + 1)) { if (w === '>' || w === '<') break; rest.push(w); }
  if (rest[0] === '--') rest.shift();
  const quote = (w) => (/^[\w.\/:=@%+,-]+$/.test(w) ? w : `"${w.replace(/(["\\$`])/g, '\\$1')}"`);
  const tail = rest.length ? ` ${rest.map(quote).join(' ')}` : '';
  for (let d = cwd; ; d = dirname(d)) {
    const pj = join(d, 'package.json');
    if (existsSync(pj)) {
      try {
        const scripts = JSON.parse(readFileSync(pj, 'utf8')).scripts || {};
        return [scripts[`pre${name}`], scripts[name] && scripts[name] + tail, scripts[`post${name}`]].filter(Boolean).join(' ; ') || null;
      } catch { return null; }
    }
    if (dirname(d) === d) return null;
  }
}

const FINDERS = new Set(['pgrep', 'pidof', 'ps', 'tasklist', 'get-process', 'gps', 'get-ciminstance', 'gcim', 'get-wmiobject', 'gwmi']);
const KILLERS = new Set(['kill', 'stop-process', 'spps', 'taskkill', 'invoke-cimmethod', 'remove-ciminstance', 'remove-wmiobject']);
function checkProcesses(segs, ctx, found) {
  const block = (reason) => found.push({ guard: 'process', decision: 'block', reason });
  let finder = false, killer = false;
  const pids = [];
  for (const { words } of segs) {
    const c = cmdWord(words);
    // Git Bash turns //PID into /PID on the way to a Windows program.
    const lower = words.map((w) => w.toLowerCase().replace(/^\/\/(?=[a-z])/, '/'));
    if (FINDERS.has(c)) finder = true;
    if (KILLERS.has(c) || (c === 'xargs' && lower.some((w) => KILLERS.has(base(w))))) killer = true;
    if (/\.(terminate|kill)\s*\(/i.test(words.join(' '))) killer = true;
    if (c === 'pkill' || c === 'killall') block(`${c} stops every process whose name matches.`);
    if (c === 'wmic' && lower.includes('process') && lower.some((w) => w === 'delete' || w === 'terminate')) block('wmic stops every process that matches.');
    if (c === 'taskkill') {
      if (lower.some((w) => w === '/im' || w === '-im') || !lower.some((w) => w === '/pid' || w === '-pid')) block('taskkill /IM stops every process with that name.');
      lower.forEach((w, k) => { if ((w === '/pid' || w === '-pid') && /^\d+$/.test(lower[k + 1] || '')) pids.push(Number(lower[k + 1])); });
    }
    if (c === 'stop-process' || c === 'spps') {
      if (lower.some((w) => w === '-name' || w === '-processname') || !lower.some((w) => w === '-id' || /^\d+$/.test(w) || /^\$\w+$/.test(w))) block('Stop-Process by name, or fed from Get-Process, stops every match.');
      // ponytail: an ID in a variable ($p.Id) is not checked; add it when a trial shows one stopping another project.
      lower.forEach((w) => { for (const n of w.split(',')) if (/^\d+$/.test(n)) pids.push(Number(n)); });
    }
    // Git Bash's kill takes its own process numbers, not Windows ones. In
    // PowerShell (Codex on Windows) kill is Stop-Process, with Windows numbers.
    if (c === 'kill' && (process.platform !== 'win32' || KILL_IS_POWERSHELL)) lower.slice(1).forEach((w) => { if (/^\d+$/.test(w)) pids.push(Number(w)); });
  }
  if (finder && killer) block('this finds processes by name or command line and stops them.');
  for (const pid of pids) {
    const why = notThisProject(pid, ctx.cwd);
    if (why) { block(why); break; }
  }
}

// ---------- whose process is it ----------

export let KILL_IS_POWERSHELL = false;
export const setKillIsPowershell = (v) => { KILL_IS_POWERSHELL = v; };
let TABLE; // one look per hook run; the list of running programs does not change that fast for this purpose
function processTable() {
  if (TABLE !== undefined) return TABLE;
  TABLE = null;
  if (process.platform === 'win32') {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,ExecutablePath,CommandLine | ConvertTo-Json -Compress'],
    { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
    try { TABLE = JSON.parse(r.stdout).map((p) => ({ pid: p.ProcessId, ppid: p.ParentProcessId, text: `${p.ExecutablePath || ''} ${p.CommandLine || ''}` })); } catch {}
  } else {
    const r = spawnSync('ps', ['-A', '-o', 'pid=,ppid=,args='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (r.status === 0) TABLE = r.stdout.split('\n').map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean).map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), text: m[3] }));
  }
  return TABLE;
}

// A stop by process ID is fine when that process, or a program it started,
// runs from this project's folder: a wrangler server runs node_modules/wrangler.
// Anything else belongs to another project or another AI session.
function notThisProject(pid, cwd) {
  const table = processTable();
  if (!table) return `could not list the running programs, so there is no way to tell whether process ${pid} belongs to this project.`;
  const me = table.find((p) => p.pid === pid);
  if (!me) return null; // nothing to stop
  const top = git(cwd, ['rev-parse', '--show-toplevel']).out.trim() || cwd;
  const norm = (s) => s.replace(/\\/g, '/').toLowerCase();
  const root = norm(toPath(top)).replace(/\/$/, '') + '/';
  const tree = [me];
  for (let k = 0; k < tree.length && k < 500; k++) tree.push(...table.filter((p) => p.ppid === tree[k].pid && p.pid !== tree[k].pid && !tree.includes(p)));
  if (tree.some((p) => norm(p.text).includes(root))) return null;
  const what = me.text.trim().replace(/\s+/g, ' ').slice(0, 160);
  return `process ${pid} does not run from this project (${what}). It may be another project's server or another AI session.`;
}

// Two uses name a secret file and show nothing: a first copy from a template (cp .env.example
// .env, when no .env is there to overwrite), and a program that loads the file itself (node
// --env-file=.env server.js). The run counts only when it names a script file that exists and
// takes no code from the line or from stdin (-e, -p, -c, -pe, a lone -, a pipe, deno eval):
// such code can print the keys.
const COPIES = new Set(['cp', 'copy', 'copy-item', 'cpi']);
function quietSecretUse(words, opens, cwd, text = '') {
  const c = cmdWord(words);
  const plain = opens.filter((w) => !w.startsWith('-') && !isAssign(w) && base(w) !== c);
  if (COPIES.has(c) && plain.length === 2 && TEMPLATE.test(plain[0]) && isSecretPath(plain[1]) && !/[~$%]/.test(plain[1]) && !existsSync(resolve(cwd, toPath(plain[1])))) return opens.filter((w) => w !== plain[1]);
  const codeOnLine = words.some((w) => /^-[a-zA-Z]*[epc]/.test(w) || ['-', '--eval', '--print', 'eval', '<', '<<'].includes(w)) || /\|\s*\S*(node|python3?|py|deno|bun)\b/i.test(text);
  const script = plain.some((w) => /\.(m?[jt]sx?|cjs|py)$/i.test(w) && existsSync(resolve(cwd, toPath(w))));
  if (SCRIPTS.test(c) && !codeOnLine && script) return opens.filter((w, k) => !/^--env-file(-if-exists)?(=|$)/.test(w) && !/^--env-file(-if-exists)?$/.test(opens[k - 1] || ''));
  return opens;
}

function checkSecretRead(words, opens, found, cwd, text) {
  if (NAMES_ONLY.has(cmdWord(words))) return;
  for (const w of quietSecretUse(words, opens, cwd, text)) {
    for (const m of noComments(w).matchAll(SECRET_IN_TEXT)) {
      if (TEMPLATE.test(m[1])) continue;
      return found.push({ guard: 'secret', decision: 'block', reason: `this command opens a secret file (${m[1]}). Its keys would end up in the chat.` });
    }
  }
}

// Every guard over one command. Returns the first block that no owner prefix lifts, else null.
export function analyze(command, cwd = process.cwd(), depth = 0, live = false) {
  const text = String(command);
  if (!/git|gh|wrangler|env|vars|credentials|service-account|pem|id_|kill|process|taskkill|wmic|spps|pnpm|npm|yarn|bun|node|deno|python|py\b|husky|dev-secret|phone\.mjs/i.test(text)) return null;
  const segs = segments(text);
  const found = [];
  const ctx = { cwd: toPath(cwd), depth, stashed: false, husky: false, live, text };
  const bypassed = (guard) => {
    const v = GUARDS[guard].bypass;
    return new RegExp(`^\\s*([A-Za-z_]\\w*=\\S*\\s+)*${v}=1(\\s|$)`).test(text);
  };
  ctx.husky = /(^|[\s;&|])(export\s+)?HUSKY=0\b|\$env:HUSKY\s*=\s*['"]?0/i.test(text) && segs.some(({ words }) => words.some((w) => base(w) === 'git'));
  // Printed text fed to a shell runs, so the secret guard reads it again.
  const toShell = /\|\s*(\S*[\/\\])?(bash|sh|zsh|dash|pwsh|powershell|cmd)(\.exe)?(\s|$)/i.test(text);
  for (const { words, opens, printed, inert } of segs) {
    if (!printed || toShell) checkSecretRead(words, opens, found, ctx.cwd, ctx.text);
    if (inert) continue; // a script that starts no program runs no command
    const c = cmdWord(words);
    if (['cd', 'pushd', 'set-location', 'sl', 'chdir'].includes(c)) {
      const k = words.findIndex((w) => base(w) === c);
      const to = words.slice(k + 1).find((w) => !w.startsWith('-') || w === '-');
      const dest = to && to !== '-' ? resolve(ctx.cwd, toPath(to.replace(/^~(?=[\/\\]|$)/, homedir()))) : null;
      if (dest && existsSync(dest)) ctx.cwd = dest; // a cd that fails leaves the shell where it was, and after ; the command goes on
      continue;
    }
    words.forEach((w, i) => {
      const b = base(w);
      if (b === 'git' && i === words.findIndex((x) => base(x) === 'git')) checkGit(words, i, ctx, found);
      if (b === 'gh' && i === words.findIndex((x) => base(x) === 'gh')) checkGh(words, i, ctx, found);
      if (b === 'wrangler' && i === words.findIndex((x) => base(x) === 'wrangler')) checkWrangler(words, i, ctx, found);
    });
    // A script that stands in for wrangler: node scripts/wrangler.mjs deploy.
    if (SCRIPTS.test(c) && !words.some((w) => base(w) === 'wrangler')) {
      const at = words.findIndex((w, j) => j > words.findIndex((x) => !isAssign(x)) && !w.startsWith('-'));
      if (at > 0 && wranglerScript(words[at], ctx.cwd)) checkWrangler(words, at, ctx, found);
    }
    const script = depth < 3 ? scriptFor(words, ctx.cwd) : null;
    if (script) {
      const r = analyze(script, ctx.cwd, depth + 1, live);
      if (live && r === true) found.push({ guard: 'live' });
      else if (r && !live) found.push({ ...r, reason: `${r.reason} (inside the package script it runs: ${script})` });
    }
  }
  checkProcesses(segs, ctx, found);
  // dev-secret.mjs --pipe (and the microsite skill's phone.mjs --pipe, a Twilio token) writes a real key to its output. It may feed only the command that stores
  // it; into anything else (| cat, | tee, a lone run) the key lands in the chat.
  // Only a command that runs it counts: a note or a message that names it runs nothing.
  // Any command word can start the script (env node, npx node, a PowerShell capture), so no first-word test: only a note that names it (echo, git, a heredoc) is skipped.
  const runsPipe = segs.some(({ words, inert }) => !inert && !['echo', 'printf', 'write-output', 'write-host', 'git', 'gh', 'cat', 'grep', 'rg', 'sed'].includes(cmdWord(words)) && words.includes('--pipe') && words.some((w) => /(^|[\/\\])(dev-secret|phone)\.mjs$/.test(w)));
  // Every run of it must be paired with a wrangler secret put it feeds: a second run in the same command (| cat) is not covered by the first pipe.
  const pipeRuns = (text.match(/(?:dev-secret|phone)\.mjs\b[^|;&\n]*\s--pipe\b/g) || []).length;
  const storedRuns = (text.match(new RegExp("(?:dev-secret|phone)\\.mjs\\b[^|;&\\n]*\\s--pipe\\b[^|;&\\n]*\\|\\s*(?:[A-Za-z_]\\w*=\\S*\\s+)*(?:(?:npx|bunx)\\s+(?:--yes\\s+|-y\\s+)?|pnpm\\s+(?:exec\\s+|dlx\\s+)?|yarn\\s+(?:dlx\\s+)?)?(?:\\S*[\\/\\\\])?wrangler(?:\\.cmd)?\\s(?:[^|;&\\n]*\\s)?secret\\s+(?:put|bulk)\\b[^|\\n]*?(?:$|[;&\\n])", 'g')) || []).length;
  if (depth === 0 && runsPipe && !(storedRuns >= 1 && storedRuns >= pipeRuns)) {
    found.push({ guard: 'secret', decision: 'block', reason: 'dev-secret.mjs --pipe (or phone.mjs --pipe) sends a real key to its output, and here that output does not go straight into wrangler secret put, so the key would show. Run: node .ownercode/dev-secret.mjs NAME --pipe | npx wrangler secret put NAME && node .ownercode/dev-secret.mjs --clear' });
  }
  if (live) return found.some((f) => f.guard === 'live');
  return found.find((f) => f.guard !== 'live' && !bypassed(f.guard)) || null;
}

// For the hooks that run a command with no one watching (proof-check's ticked checks, task-page-refresh's
// sync command): true when the command changes the live site or the repository on GitHub (a merge,
// a deploy, a rollback, a secret, a remote migration or SQL, a remote storage write), read through
// package scripts as analyze reads them. No prefix lifts it. The PreToolUse verdicts do not use it.
export const changesLive = (command, cwd = process.cwd()) => analyze(command, cwd, 0, true) === true;
export const LIVE_REFUSAL = 'a check must only read, and this one changes the live site or the repository.';

// A repo that runs its own guards opts out with a committed .ownercode/own-guards file at its root.
// Its first line names where those guards live. `start` is the project folder (CLAUDE_PROJECT_DIR,
// else the session folder), never the folder a command runs in, so a throwaway repo made inside the
// project cannot opt out for it. The text comes from HEAD of the repo that holds `start`
// (`HEAD:<path>` is read from that repo's root), never from the working copy, so an uncommitted edit,
// a marker in a nested repo, or one in a repo above the project's own does nothing. Any git failure
// means no opt-out. Returns the line or null.
export function ownGuards(start) {
  if (!start || !existsSync(start)) return null;
  const r = spawnSync('git', ['show', 'HEAD:.ownercode/own-guards'], { cwd: start, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  if (r.status !== 0 || typeof r.stdout !== 'string') return null;
  return r.stdout.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || null;
}

// The guards whose advice names a safe way round: the agent takes it and goes on, and does not
// wait for the owner. The others (secret, cloud) guard a real limit that only the owner can lift.
const SAFE_WAY = new Set(['no-verify', 'reset', 'discard', 'migration', 'global-config', 'process', 'pr-merge']);
// The prefix counts only at the very start of the command (see bypassed in analyze).
const PREFIX_FIRST = 'The prefix must be the very first thing in the command: with anything in front of it (cd ... &&, another command), the guard blocks again.';

export function message(r) {
  const g = GUARDS[r.guard];
  const head = `BLOCK: ${r.reason} (Ownercode ${r.guard} guard)\n${r.advice || g.advice}\n`;
  if (SAFE_WAY.has(r.guard) && !r.crash) {
    return head + 'Use that way and say so in your report.\n' +
      `Only if the owner asked for this exact command, re-run it as:\n    ${g.bypass}=1 <the same command>\n${PREFIX_FIRST} Do NOT add the prefix on your own.`;
  }
  return head + `If the owner said yes to this exact command, re-run it as:\n    ${g.bypass}=1 <the same command>\n${PREFIX_FIRST}\n` +
    'Do NOT add the prefix on your own, and do not offer it as a shortcut. Tell the owner in plain words what was stopped and why.';
}

// Every verdict is allow or block. Claude Code: a block is exit 2 with the reason on stderr.
// Codex: a "deny" with the reason, because on Windows Codex turns exit 2 into 1, a failed hook.
function main() {
  // The one off switch, for a computer that runs another guard. It is read from the tool's own
  // environment, so a prefix on the command the agent runs (OWNERCODE_GUARDS=off git ...) does nothing.
  if (process.env.OWNERCODE_GUARDS === 'off') process.exit(0);
  const codex = process.argv.includes('--codex');
  let input = {};
  try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch {}
  setKillIsPowershell(codex || input.tool_name === 'PowerShell');
  let command = input.tool_input?.command;
  if (Array.isArray(command)) command = command.join(' ');
  if (typeof command !== 'string' || !command.trim()) process.exit(0);
  let r;
  try { r = analyze(command, input.cwd || process.cwd()); } catch (e) {
    // A guard that crashes must not fail open with no word.
    r = { guard: 'discard', decision: 'block', crash: true, reason: `the Ownercode guard crashed (${e.message}), so this command was not checked. Tell the owner.` };
  }
  if (!r) process.exit(0);
  // Checked only for a command a guard would stop, so the opt-out costs nothing on every other command.
  if (ownGuards(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd())) process.exit(0);
  const text = message(r);
  if (codex) {
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: text } }));
    process.exit(0);
  }
  process.stderr.write(text + '\n');
  process.exit(2);
}

if (process.argv[1] && (process.argv[1] ? realpathSync(process.argv[1]) : '') === fileURLToPath(import.meta.url)) main();
