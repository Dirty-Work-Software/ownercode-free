// Runs a command from a repo file the way the agent's own Bash tool would:
// Git Bash on Windows when one is installed, so quotes and && mean the same.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

export function gitBash() {
  if (process.platform !== 'win32') return null;
  const local = process.env.LOCALAPPDATA || '';
  for (const p of [process.env.CLAUDE_CODE_GIT_BASH_PATH, 'C:/Program Files/Git/bin/bash.exe', 'C:/Program Files (x86)/Git/bin/bash.exe', local && join(local, 'Programs/Git/bin/bash.exe')]) {
    if (p && existsSync(p)) return p;
  }
  return null;
}

export function runShell(cmd, cwd, timeout = 110_000) {
  const bash = gitBash();
  const opts = { cwd, encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 64 * 1024 * 1024 };
  return bash ? spawnSync(bash, ['-c', cmd], opts) : spawnSync(cmd, { ...opts, shell: true });
}

export const tail = (r, n = 5) => `${r.stdout || ''}\n${r.stderr || ''}`.trim().split(/\r?\n/).slice(-n).join('\n').slice(-1500);
