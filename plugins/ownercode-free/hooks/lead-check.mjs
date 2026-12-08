#!/usr/bin/env node
// Before a helper (subagent) starts in an Ownercode project whose AGENTS.md has the lead rule: the call must name
// its model. A helper with no model inherits the lead's, so a lead on the top model would build everything on it.
// The plugin's own helpers (ownercode:...) name model and effort themselves, and a fork always runs on the lead's
// model, so both pass. Silent when it passes, and in a project without the rule.
//
// Why (task 104, 2026-12-06): the rule "every Agent call passes model and effort, from the routing table" was
// advisory, and the guards watch shell commands only. It is a check a machine can run, so it is a hook.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findProjects } from './project-notes.mjs';

if (process.env.OWNERCODE_GUARDS === 'off') process.exit(0);
let input = {};
try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { process.exit(0); }
const t = input.tool_input || {};
const type = String(t.subagent_type || '');
if (t.model || type.startsWith('ownercode:') || type === 'fork') process.exit(0);
const projects = [...new Set([input.cwd, process.env.CLAUDE_PROJECT_DIR].filter(Boolean).flatMap(findProjects))];
const ruled = projects.find((p) => { try { return readFileSync(join(p, 'AGENTS.md'), 'utf8').includes('The session that runs a program is a lead'); } catch { return false; } });
if (!ruled) process.exit(0);
const reason = `This helper has no model, so it would run on yours. ${join(ruled, 'AGENTS.md')} ("The session that runs a program is a lead"): every helper call passes model and effort from the routing table (the Ownercode settings skill, --routing). A building piece goes to ownercode:builder-light or ownercode:builder-heavy. Send the call again with model and effort set.`;
console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }));
