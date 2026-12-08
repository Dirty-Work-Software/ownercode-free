#!/usr/bin/env node
// After a shell command in a cloud session: when an Ownercode project has turned up that this session has not
// checked yet (a repo cloned or attached mid-session), tell the agent where its rules are and run the project
// checks the session start runs (project-notes.mjs). Once per project per session; silent otherwise.
//
// Why (task 104, 2026-12-06): a Claude project's thread starts in a home folder and its repo is cloned later, so
// the start check never saw the repo. The owner's "Ownercode was updated, bring in the new files" note never
// reached a cloud thread, and the thread did not read the repo's AGENTS.md unless told to.
// Hook events that fire on a new folder (CwdChanged, DirectoryAdded) cannot add context for Claude
// (code.claude.com/docs/en/hooks, 2026-12-07), so this rides on PostToolUse, which can.
// On the owner's computer a session starts in its repo and self-check.mjs covers it, so this does nothing there.
import { readFileSync } from 'node:fs';
import { findProjects, seenProjects, markSeen, projectNotes } from './project-notes.mjs';

if (process.env.CLAUDE_CODE_REMOTE !== 'true' || process.env.OWNERCODE_GUARDS === 'off') process.exit(0);
let input = {};
try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { process.exit(0); }
const seen = seenProjects(input.session_id);
const found = [...new Set([input.cwd, process.env.CLAUDE_PROJECT_DIR].filter(Boolean).flatMap(findProjects))].filter((d) => !seen.has(d));
if (!found.length) process.exit(0);
const lines = [];
for (const d of found) {
  lines.push(`Ownercode project found at ${d}. Its rules are in ${d}/AGENTS.md: read it before any work there, and follow it.`);
  for (const n of await projectNotes(d)) lines.push(`- ${n}`);
}
markSeen(input.session_id, found);
console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: lines.join('\n') } }));
