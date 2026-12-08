#!/usr/bin/env node
// Before the first question to the owner in a session (the question tool, or a project thread's decision card):
// hand the agent this project's own question rule, read from its AGENTS.md at that moment, and ask it to send the
// question again, changed or as it is. Once per session and project; silent when the project has no such rule.
//
// Why (task 104, 2026-12-06): the rule (pros and cons for every option, a best-of-both only with a named benefit)
// sits in the middle of a long AGENTS.md read once at the start, and a thread that never loaded the blueprint
// skill asked without it. The rule is read live from the project, so there is no second copy to go stale
// (the owner, 2026-12-03: text outside AGENTS.md points, it never restates a rule).
// A hook's added context reaches Claude only after the call, so the first call is held back instead.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { findProjects } from './project-notes.mjs';

if (process.env.OWNERCODE_GUARDS === 'off') process.exit(0);
let input = {};
try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { process.exit(0); }
const RULE = /^- \*\*A real decision goes through the question tool.*$/m;
const projects = [...new Set([input.cwd, process.env.CLAUDE_PROJECT_DIR].filter(Boolean).flatMap(findProjects))];
for (const p of projects) {
  let rule = null;
  try { rule = readFileSync(join(p, 'AGENTS.md'), 'utf8').match(RULE)?.[0]; } catch {}
  if (!rule) continue;
  const stamp = join(tmpdir(), `ownercode-question-rule-${createHash('sha256').update(`${input.session_id}\0${p}`).digest('hex').slice(0, 16)}`);
  if (existsSync(stamp)) process.exit(0);
  try { writeFileSync(stamp, '1'); } catch { process.exit(0); }
  const reason = `Held once per session: before this question goes out, check it against this project's question rule (${join(p, 'AGENTS.md')}), then send it again, changed or as it is.\n\n${rule.replace(/^- /, '')}`;
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }));
  process.exit(0);
}
