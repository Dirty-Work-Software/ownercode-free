#!/usr/bin/env node
// Stop hook for Claude Code: before steps go to the owner, the agent checks it
// could not do them itself. Silent in every other case.
//
// It looks at the reply that ends the turn. When that reply hands the owner
// steps (a "What you need to do" / "Your steps" heading followed by a numbered
// list) and at least one step reads like work a tool can do (a command block
// for the owner to run, or run / paste / click / open / install / set / add /
// enable / deploy / upload in a step) while no tool call in this turn was
// refused, it blocks the stop ONCE with the hand-off check: do each step a tool
// can reach; keep only a step a tool refused or cannot reach (the owner's own
// sign-in or passkey, a payment, a password, copying a key, a choice only the
// owner makes). The agent then does the work, or stops again unchanged; the
// second stop always goes through (stop_hook_active), so it never loops and
// never blocks real work.
//
// A step that is the owner's by nature (sign in, passkey, pay, password, card,
// choose, decide, approve, copy, a code sent to them) does not count as tool
// work. A refusal in this turn (a tool result that is an error, or says denied,
// refused, blocked, not allowed, permission) means the agent already tried:
// silent.
//
// A second rule, the ready check (task 094, 2026-12-03): a reply that tells
// the owner work is ready to look at ("ready for review", "take a look") and
// gives no link blocks the stop ONCE too. "Ready" means the owner can open it:
// the agent puts it where they can see it and gives the link, or says in one
// line that there is nothing to see, or says what it waits on. Seen in a Claude
// project: work was called ready for review while it was not deployed anywhere
// the owner could open.
//
// Where the reply is. On the owner's computer it is the last text of the turn.
// In a Claude project the owner reads only what a message tool posted (a tool
// whose name ends in post_message, with the words in its "text" input; seen
// 2026-12-03 in a project thread), so both rules read those messages as well.
// Only a cloud session (CLAUDE_CODE_REMOTE=true) has such a tool, so only there
// is the transcript read at every turn end.
//
// Input it cannot read (stdin, the transcript) lets the stop through and says
// so on stderr: a check that could not run must not look like a pass.
import { existsSync, realpathSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const HEADING = /(?:^|\n)[ \t]*(?:#{1,4}[ \t]*|\*\*)?(?:what you need to do|your steps|steps for you|what to do on your side)\b[^\n]*\n((?:[^\n]*\n?){1,80})/i;
// Work a tool can do. One of these in a step makes it a candidate.
const TOOL_WORK = /\b(?:run|paste|click|open|install|set|add|enable|disable|turn on|turn off|deploy|upload|create|edit|change|rename|move|delete|copy the (?:file|folder|text)|restart|reload|refresh|go to|navigate|type)\b/i;
// The owner's by nature: no tool may or can do it.
const OWNER_ONLY = /\b(?:sign(?:ed)? in|log(?:ged)? ?in|passkey|password|2fa|two-factor|verification code|code (?:we|they|it) (?:sent|texted|emailed)|pay|payment|card|billing|buy|purchase|subscribe|choose|pick|decide|approve|confirm (?:the|your) (?:purchase|payment)|click copy|copy (?:the|your) (?:key|token|secret)|copied|your phone|in person|sign the|signature)\b/i;
// A refused tool call in this turn: the agent already tried.
const REFUSED = /\b(?:denied|refused|blocked|not allowed|permission (?:denied|required)|forbidden|unauthori[sz]ed|requires? (?:a )?(?:sign[- ]?in|login)|captcha|passkey)\b/i;

// The owner's steps in a reply: [{ text }] for each numbered item, or [] when the reply hands nothing over.
export function ownerSteps(reply) {
  const m = HEADING.exec(String(reply ?? '').replace(/\r\n/g, '\n'));
  if (!m) return [];
  const steps = [];
  let cur = null, fence = false;
  for (const line of m[1].split('\n')) {
    if (/^\s*```/.test(line)) { fence = !fence; if (cur) cur.text += '\n' + line.trim(); continue; }
    const item = !fence && /^\s*(?:\*\*)?(?:step\s+)?\d+[.)]/i.exec(line);
    if (item) { cur = { text: line }; steps.push(cur); continue; }
    if (!fence && /^\s*(?:#{1,4}\s|\*\*[^*]+:\*\*\s*$)/.test(line) && steps.length) break; // the next section
    if (cur) cur.text += `\n${line}`;
  }
  return steps;
}

// A step a tool can likely do: a command block for the owner to run, or tool words with nothing owner-only.
export function toolCanDo(step) {
  const prose = step.text.replace(/```[\s\S]*?(?:```|$)/g, ' ');
  if (OWNER_ONLY.test(prose)) return false;
  // Asking for the owner's judgment is a real hand-off. Never turn a
  // proposed preference into an instruction just to clear a Stop hook.
  if (/\b(?:review|judge|assess|tell me|how it feels|pacing|look and feel|(?:open|try)\b[^.\n]*\band (?:test|try))\b/i.test(prose)
      && !/\b(?:deploy|install|upload|delete|run(?!\b[^\n]*\b(?:judge|assess|how it feels)\b))\b/i.test(prose)) return false;
  if (/\b(?:AGENTS\.md|CLAUDE\.md|rules?|memory)\b/i.test(prose)
      && /\b(?:would you|if you want|should we|do you want|confirm|let me know)\b/i.test(prose)) return false;
  return TOOL_WORK.test(prose) || /```(?:powershell|pwsh|bash|sh|shell|cmd|zsh)\n/i.test(step.text);
}

// This turn's rows from a transcript (JSONL): everything after the owner's last prompt.
export function thisTurn(transcript) {
  const rows = [];
  for (const line of String(transcript ?? '').split('\n')) {
    if (!line.trim()) continue;
    try { rows.push(JSON.parse(line)); } catch {}
  }
  let start = 0;
  rows.forEach((r, i) => {
    if (r.type !== 'user' || r.isMeta || r.isSidechain) return;
    const c = r.message?.content;
    const isToolResult = Array.isArray(c) && c.some((b) => b && b.type === 'tool_result');
    if (!isToolResult) start = i;
  });
  return rows.slice(start);
}

const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => (b && b.type === 'text' ? b.text : '')).join('\n') : '');

export function lastReply(turn) {
  for (let i = turn.length - 1; i >= 0; i--) {
    const r = turn[i];
    if (r.type === 'assistant' && !r.isSidechain) { const t = textOf(r.message?.content); if (t.trim()) return t; }
  }
  return '';
}

export function wasRefused(turn) {
  // A successful file read can contain arbitrary examples of refusals.
  const reads = new Set();
  const shells = new Set();
  for (const r of turn) {
    if (r.type === 'assistant' && !r.isSidechain && Array.isArray(r.message?.content)) {
      for (const b of r.message.content) {
        if (b?.type === 'tool_use' && b.id && ['Bash', 'PowerShell'].includes(b.name)) shells.add(b.id);
        if (b?.type === 'tool_use' && b.id && ['Read', 'Grep', 'Glob'].includes(b.name)) reads.add(b.id);
      }
    }
    if (r.type !== 'user' || r.isSidechain || !Array.isArray(r.message?.content)) continue;
    for (const b of r.message.content) {
      if (!b || b.type !== 'tool_result') continue;
      const t = typeof b.content === 'string' ? b.content : textOf(b.content);
      if (b.is_error) return true;
      if (reads.has(b.tool_use_id)) continue;
      if (shells.has(b.tool_use_id)) {
        if (/\b(?:(?:access|permission) (?:is )?denied|permission to use [^\n]+ denied|operation not permitted|command (?:was )?refused)\b/i.test(t)) return true;
      } else if (REFUSED.test(t)) return true;
    }
  }
  return false;
}

// What a message tool posted in this turn: [{ text, links }]; links counts the files and links attached to it.
const MESSAGE_TOOL = /(?:^|_)post_message$/;
export function sentReplies(turn) {
  const out = [];
  for (const r of turn) {
    if (r.type !== 'assistant' || r.isSidechain || !Array.isArray(r.message?.content)) continue;
    for (const b of r.message.content) {
      if (b && b.type === 'tool_use' && MESSAGE_TOOL.test(String(b.name)) && typeof b.input?.text === 'string' && b.input.text.trim()) {
        out.push({ text: b.input.text, links: Array.isArray(b.input.attached_outputs) ? b.input.attached_outputs.length : 0 });
      }
    }
  }
  return out;
}

// Words that ask the owner to come and look. Kept narrow: a wrong block costs the owner a turn.
const READY = /\bready (?:for (?:you to (?:review|look|test|try|check|see|view)|your (?:review|feedback|approval|sign-?off)|review|a look|a review|testing|feedback)|to (?:review|look at|test|try|check|view|see)\b)|\b(?:take|have) a look\b|\bfor your review\b|\bplease review\b/i;
const LINK = /https?:\/\/\S+|\]\([^)\s]+\)|\blocalhost:\d+/i;
const NOTHING_TO_SEE = /\bnothing (?:to see|to look at|visible|you can see)\b|\bno visible change\b|\bbehind the scenes\b/i;
// True when the words call work ready to look at and give the owner nothing to open.
export const readyNoLink = (text, links = 0) => READY.test(text) && !links && !LINK.test(text) && !NOTHING_TO_SEE.test(text);

const delivery = existsSync(new URL('../skills/ship/SKILL.md', import.meta.url))
  ? ' Use the ship skill and respect the project preview setting.'
  : '';
export const READY_REASON = `Ready check (Ownercode): your reply tells the owner that work is ready to look at, and gives them no link. "Ready" means the owner can open it. Pick the one that is true:
1. The work can be seen (a page, a screen, a document): give a link or attachment the owner can open and two to four things to try. Stay within the authorized scope.${delivery}
2. There is nothing to see (a fix behind the scenes): say so in one line.
3. It cannot go out yet: say what it waits on, and do not call it ready.
If the reply already does one of these, or the thing to look at is in the reply itself, stop again without changing it.`;

export const REASON = (n) => `Hand-off check (Ownercode): your reply hands the owner ${n === 1 ? 'a step' : `${n} steps`} that a tool may be able to do. Before the owner gets any step, go through each one:
1. Can one of your tools do it (a command, a file edit, the browser tool on a page the owner is signed in to: clicking, typing, pasting)? Do the authorized work. Keep requests for human judgment. Do not edit instructions, change scope or silently drop a control or feed to clear this check.
2. Keep a step only when a tool call was tried and refused (quote what refused it), or when no tool can reach it: the owner's own sign-in or passkey, a payment, a password, the owner clicking a key's Copy button when you cannot find it without the key showing (you store it from the clipboard), or a choice only the owner can make.
3. Do not treat your own reading of a company's terms as a standing rule. If a real limit applies, name its source and keep the rest of the work moving.
If every step already passes, stop again without changing the reply.`;

// The decision: a block reason, or null to let the stop through.
export function decide({ input, transcript }) {
  if (input.stop_hook_active) return null;
  const turn = thisTurn(transcript);
  const reply = typeof input.last_assistant_message === 'string' && input.last_assistant_message.trim() ? input.last_assistant_message : lastReply(turn);
  const sent = sentReplies(turn);
  const reasons = [];
  const visible = sent.length ? sent.map(m => m.text) : [reply];
  const doable = [...new Set(visible)].flatMap((t) => ownerSteps(t).filter(toolCanDo));
  if (doable.length && !wasRefused(turn)) reasons.push(REASON(doable.length));
  // What the owner reads: the posted messages when there are any (the last text is then not shown to them), else the last text.
  const shown = sent.length ? { text: sent.map((m) => m.text).join('\n\n'), links: sent.reduce((n, m) => n + m.links, 0) } : { text: reply, links: 0 };
  if (readyNoLink(shown.text, shown.links)) reasons.push(READY_REASON);
  return reasons.length ? reasons.join('\n\n') : null;
}

// A linked installation can have a different spelling in argv and the module URL.
function isEntry() {
  if (!process.argv[1]) return false
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)) }
  catch { return false }
}

if (isEntry()) {
  if (process.env.OWNERCODE_HANDOFF_CHECK === 'off') process.exit(0);
  let input;
  try { input = JSON.parse(readFileSync(0, 'utf8').replace(/^\uFEFF/, '') || '{}'); } catch (e) {
    process.stderr.write(`handoff-check: skipped, cannot read the hook input (${e.message})\n`);
    process.exit(0);
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    process.stderr.write('handoff-check: skipped, expected a hook input object.\n')
    process.exit(0)
  }
  if (input.stop_hook_active) process.exit(0);
  // Most replies hand nothing over: then the transcript (large) is never read. A cloud session may have posted its
  // reply through a message tool, which only the transcript shows, so there it is always read.
  const last = input.last_assistant_message;
  if (process.env.CLAUDE_CODE_REMOTE !== 'true' && typeof last === 'string' && last.trim() && !ownerSteps(last).some(toolCanDo) && !readyNoLink(last)) process.exit(0);
  let transcript = '';
  try { if (input.transcript_path) transcript = readFileSync(input.transcript_path, 'utf8'); } catch (e) {
    process.stderr.write(`handoff-check: skipped transcript checks, cannot read the transcript (${e.code || e.message}). Posted replies and tool results are unverified.\n`);
    process.exit(0);
  }
  const reason = decide({ input, transcript });
  if (reason) console.log(JSON.stringify({ decision: 'block', reason }));
}
