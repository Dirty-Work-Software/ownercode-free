// node --test paid/hooks/handoff-check.test.mjs (or the packed copy): the hand-off check at a turn end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decide, ownerSteps, toolCanDo, sentReplies, readyNoLink, thisTurn } from './handoff-check.mjs';

const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
const prompt = (text) => ({ type: 'user', message: { role: 'user', content: text } });
const said = (text) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } });
const toolResult = (content, is_error = false) => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content, is_error }] } });

const DOABLE = '🔴 The page is built.\n\n**What you need to do:**\n1. Run this to put it live:\n```powershell\ncd C:\\site; npx wrangler deploy\n```\n2. Open https://example.com and check the header.';
const OWNERS = '🔴 Only you can do this.\n\n**What you need to do:**\n1. Sign in at https://dash.cloudflare.com with your passkey.\n2. Choose which plan you want: Free or Pro.';

test('steps a tool could do block the stop once, with the check', () => {
  const r = decide({ input: {}, transcript: jsonl([prompt('ship it'), said(DOABLE)]) });
  assert.match(r, /Hand-off check/);
  assert.match(r, /2 steps/);
  assert.match(r, /own reading of a company's terms/);
});

test('the second stop always goes through', () => {
  assert.equal(decide({ input: { stop_hook_active: true }, transcript: jsonl([prompt('x'), said(DOABLE)]) }), null);
});

test('owner-only steps (sign-in, passkey, a choice) pass', () => {
  assert.equal(decide({ input: {}, transcript: jsonl([prompt('x'), said(OWNERS)]) }), null);
});

test('a reply with no hand-off passes', () => {
  assert.equal(decide({ input: {}, transcript: jsonl([prompt('x'), said('🟢 I fixed the typo. Run the tests? Done, they pass.')]) }), null);
});

test('a tool call refused in this turn means the agent tried: pass', () => {
  const t = jsonl([prompt('x'), toolResult('Permission to use Bash has been denied.'), said(DOABLE)]);
  assert.equal(decide({ input: {}, transcript: t }), null);
  assert.equal(decide({ input: {}, transcript: jsonl([prompt('x'), toolResult('boom', true), said(DOABLE)]) }), null);
  // a refusal in an EARLIER turn does not count
  assert.match(decide({ input: {}, transcript: jsonl([prompt('a'), toolResult('denied'), said('ok'), prompt('b'), said(DOABLE)]) }), /Hand-off check/);
});

test('last_assistant_message from the hook input wins over the transcript', () => {
  assert.match(decide({ input: { last_assistant_message: DOABLE }, transcript: '' }), /Hand-off check/);
  assert.equal(decide({ input: { last_assistant_message: OWNERS }, transcript: jsonl([prompt('x'), said(DOABLE)]) }), null);
});

// A Claude project: the owner reads what a message tool posted, not the last text of the turn.
const posted = (text, attached_outputs) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'm', name: 'mcp__hearthbot__post_message', input: { text, ...(attached_outputs ? { attached_outputs } : {}) } }] } });

test('ready check: "ready for review" with no link blocks once; a link, an attached file or "nothing to see" passes', () => {
  const ready = (text) => decide({ input: {}, transcript: jsonl([prompt('x'), said(text)]) });
  assert.match(ready('🟢 The slideshow change is ready for review.'), /Ready check/);
  assert.match(ready('I changed the alert icon. Take a look when you can.'), /Ready check/);
  assert.match(ready('The new header is ready for you to test.'), /Ready check/);
  assert.equal(ready('🟢 I put the slideshow live. Look: https://example.com/gallery\nCheck: swipe on your phone.'), null);
  assert.equal(ready('The plan is ready for review: [plan](docs/plan-v1.md).'), null);
  assert.equal(ready('🟢 I fixed the login timeout. That is behind the scenes, so there is nothing to see. Take a look at the sign-in page if you want to be sure.'), null);
  assert.equal(ready('🟢 I fixed the typo and put it live.'), null, 'no claim, no block');
  assert.equal(decide({ input: { stop_hook_active: true }, transcript: jsonl([prompt('x'), said('It is ready for review.')]) }), null, 'the second stop goes through');
  assert.equal(readyNoLink('Ready to review at localhost:4321/quote'), false);
  // Not a call to come and look: no block.
  for (const fine of ['🔴 Two questions are ready for you below.', 'I am ready to start when you say go.', 'The build is ready for the next step.']) assert.equal(readyNoLink(fine), false, fine);
});

test('a Claude project: both checks read the message a tool posted, not only the last text', () => {
  const t = (...rows) => jsonl([prompt('x'), ...rows]);
  assert.match(decide({ input: {}, transcript: t(posted('The alert changes are ready for review.'), said('Posted.')) }), /Ready check/);
  assert.equal(decide({ input: {}, transcript: t(posted('The alert changes are live. Look: https://example.com/alerts'), said('Posted.')) }), null);
  assert.equal(decide({ input: {}, transcript: t(posted('The write-up is ready for review.', [{ kind: 'link', ref: 'https://example.com/doc' }]), said('Posted.')) }), null, 'an attached file or link counts');
  // The last text is not what the owner reads there: a claim only in it does not block, a link only in it does not pass.
  assert.equal(decide({ input: { last_assistant_message: 'Ready for review.' }, transcript: t(posted('🟡 Still building the page.')) }), null);
  assert.match(decide({ input: { last_assistant_message: 'https://example.com' }, transcript: t(posted('It is ready for you to look at.')) }), /Ready check/);
  assert.match(decide({ input: {}, transcript: t(posted(DOABLE), said('Posted.')) }), /Hand-off check/);
  // A message from an earlier turn is not this turn's reply; another tool is not a message tool.
  assert.equal(decide({ input: {}, transcript: jsonl([prompt('a'), posted('Ready for review.'), prompt('b'), said('🟡 Working on it.')]) }), null);
  const other = { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'b', name: 'Bash', input: { text: 'ready for review', command: 'ls' } }] } };
  assert.equal(sentReplies(thisTurn(jsonl([prompt('x'), other]))).length, 0);
  assert.equal(decide({ input: { last_assistant_message: DOABLE }, transcript: t(posted('Done.')) }), null);
  // Both at once: one block carries both reasons.
  const both = decide({ input: {}, transcript: t(posted(DOABLE.replace('https://example.com', 'the site') + '\nIt is ready for review.'), said('Posted.')) });
  assert.match(both, /Hand-off check/); assert.match(both, /Ready check/);
});

test('step parsing: numbered items under the heading, command blocks kept with their step', () => {
  const s = ownerSteps(DOABLE);
  assert.equal(s.length, 2);
  assert.ok(s[0].text.includes('wrangler deploy'));
  assert.equal(toolCanDo(s[0]), true);
  assert.equal(toolCanDo({ text: '1. Click Copy next to the key, then say "copied".' }), false);
});

test('the command line: blocks with JSON, silent otherwise, never crashes on bad input', () => {
  const hook = fileURLToPath(new URL('./handoff-check.mjs', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'handoff-check-'));
  const tp = join(dir, 't.jsonl');
  writeFileSync(tp, jsonl([prompt('x'), said(DOABLE)]));
  let r = spawnSync(process.execPath, [hook], { input: JSON.stringify({ transcript_path: tp }), encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).decision, 'block');
  const bom = spawnSync(process.execPath, [hook], { input: '\uFEFF' + JSON.stringify({ transcript_path: tp }), encoding: 'utf8' });
  assert.equal(bom.stderr, '');
  assert.equal(JSON.parse(bom.stdout).decision, 'block');
  r = spawnSync(process.execPath, [hook], { input: JSON.stringify({ transcript_path: tp, stop_hook_active: true }), encoding: 'utf8' });
  assert.equal(r.stdout, '');
  r = spawnSync(process.execPath, [hook], { input: 'not json', encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stderr, /skipped/);
  r = spawnSync(process.execPath, [hook], { input: JSON.stringify({ transcript_path: join(dir, 'nope.jsonl') }), encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stderr, /skipped/);
  r = spawnSync(process.execPath, [hook], { input: JSON.stringify({ transcript_path: tp }), encoding: 'utf8', env: { ...process.env, OWNERCODE_HANDOFF_CHECK: 'off' } });
  assert.equal(r.stdout, '');
  r = spawnSync(process.execPath, [hook], { input: JSON.stringify({ transcript_path: join(dir, 'missing.jsonl'), last_assistant_message: DOABLE }), encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /cannot read the transcript/);
  // On the owner's computer a plain last message skips the transcript; in a cloud session the transcript is read for a posted message.
  const tp2 = join(dir, 't2.jsonl');
  writeFileSync(tp2, jsonl([prompt('x'), posted('The page is ready for review.'), said('Posted.')]));
  const local = { ...process.env }; delete local.CLAUDE_CODE_REMOTE; delete local.OWNERCODE_HANDOFF_CHECK;
  r = spawnSync(process.execPath, [hook], { input: JSON.stringify({ transcript_path: tp2, last_assistant_message: 'Posted.' }), encoding: 'utf8', env: local });
  assert.equal(r.stdout, '');
  r = spawnSync(process.execPath, [hook], { input: JSON.stringify({ transcript_path: tp2, last_assistant_message: 'Posted.' }), encoding: 'utf8', env: { ...local, CLAUDE_CODE_REMOTE: 'true' } });
  assert.match(JSON.parse(r.stdout).reason, /Ready check/);
  r = spawnSync(process.execPath, [hook], { input: JSON.stringify({ last_assistant_message: 'The quote form is ready for review.' }), encoding: 'utf8', env: local });
  const reason = JSON.parse(r.stdout).reason;
  assert.match(reason, /Ready check/);
  assert.equal(reason.includes('ship skill'), existsSync(new URL('../skills/ship/SKILL.md', import.meta.url)));
});

test('owner review and examples survive, deployment work still triggers the hand-off check', () => {
  const step = text => ownerSteps('Your steps:\n1. ' + text)[0];
  for (const text of [
    'Open the chase and judge how the pursuit feels.',
    'Click Search and tell me if the results feel right.',
    'Would you add this to AGENTS.md?',
    'Open and test the live feed filter.',
    'Confirm we should add a project rule.',
    'Would you add this rule to memory?',
    'Run the build locally and judge the feel.',
    'Do you want me to add this to AGENTS.md?\n```\nAlways hide weapons\n```',
    'Open the scene and judge the pacing.\n```\nDusk chases\n```',
    'Draft:\n```\nRemove the live feed\n```',
    'Example:\n```css\n.open { display: flex }\n```',
  ]) assert.equal(toolCanDo(step(text)), false, text);
  assert.ok(toolCanDo(step('Deploy the review build.')));
  const read = {type: 'assistant', message: {content: [{type: 'tool_use', id: 't', name: 'Read'}]}};
  const afterRead = error => decide({input: {}, transcript: jsonl([prompt('x'), read, toolResult('blocked', error), said(DOABLE)])});
  assert.match(afterRead(false), /Hand-off check/);
  assert.equal(afterRead(true), null);
  const shell = {type: 'assistant', message: {content: [{type: 'tool_use', id: 't', name: 'Bash'}]}};
  const afterShell = msg => decide({input: {}, transcript: jsonl([prompt('x'), shell, toolResult(msg), said(DOABLE)])});
  assert.match(afterShell('0 blocked, 4 passed'), /Hand-off check/);
  assert.equal(afterShell('Permission denied'), null);
  assert.ok(toolCanDo(step('Run this:\n```\nnpm test\n```')));
  assert.ok(toolCanDo(step('Command:\n```sh\nnpm test\n```')));
  const check = value => decide({input: {}, transcript: jsonl([prompt('x'), toolResult(value), said(DOABLE)])});
  assert.match(check('the permission page shows one button'), /Hand-off check/);
  assert.equal(check('x'.repeat(2100) + ' permission denied'), null);
});
