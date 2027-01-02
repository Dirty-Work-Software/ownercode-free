# Ownercode Free changelog

Newest first. Each release says what changed and what you must do. After an update, ask the agent: "What changed in Ownercode Free, and what must I do?"

## 0.48.0-free (2027-01-01)

### For you, the owner
- **Your brief stays in charge.** Ownercode now reminds Claude to keep the features, tone, buttons and data sources you asked for. It asks Claude to explain any limits, test what changed and get an independent review. <!-- paid/hooks/self-check.mjs -->
- **One correction fixes the task.** A lasting rule needs your explicit request or two separate cases of the same problem. You can review a draft or try a screen without that feedback becoming an instruction to change it. <!-- paid/hooks/handoff-check.mjs, paid/starter/AGENTS.md -->

### What you must do
- Update Ownercode and start a new session.

## 0.47.0-free (2027-01-01)

### For you, the owner
- No changes to Free in this release. <!-- paid/free-pack/ -->

### What you must do
- Nothing.

## 0.46.0-free (2027-01-01)

### For you, the owner
- **Your install page now has every step.** It shows how to get your computer ready, install Ownercode and start your first project. It also has common problems with their fixes, and tips for using Ownercode. Open it with your install link, or get the link again at https://pro.ownercode.dev/me. <!-- paid/delivery/worker.mjs (installPage), paid/delivery/steps.mjs -->

### What you must do
- Nothing.

## 0.45.0-free (2026-12-30)

### For you, the owner
- **Ownercode now installs Git and Node.js for you.** Before, you had to get both yourself first. Now you install Ownercode, send `/ownercode:start`, and it adds whatever your computer is missing. <!-- paid/free-pack/skills/start/SKILL.md, paid/delivery/pack.mjs; tasks/141-CODE-easier-onboarding.md -->

### What you must do
- Nothing.

## 0.44.0-free (2026-12-29)

### For you, the owner
- Nothing changed in Ownercode Free. This version only keeps Free numbered with Pro 0.44.0, whose tablet check and list design rules are Pro only.

### What you must do
- Nothing.

## 0.43.0-free (2026-12-23)

### For you, the owner
- Nothing changed in Ownercode Free. This version only keeps Free numbered with Pro 0.43.0, whose weekly search watch is Pro only.

### What you must do
- Nothing.

## 0.42.0-free (2026-12-23)

### For you, the owner
- Nothing changed in Ownercode Free. This version only keeps Free numbered with Pro 0.42.0, whose new AI search numbers and Search Console connection are Pro only.

### What you must do
- Nothing.

## 0.41.0-free (2026-12-21): shorter rules

### For you, the owner
- **Your project's rules are shorter.** The rule file every session reads first (`AGENTS.md`) is about a fifth shorter, so each session spends less of its memory on rules before it starts on your work. The rules themselves are the same; repeats and leftovers are gone. <!-- paid/free-pack/starter/AGENTS.md; tasks/archive/137-CODE-rules-cleanup-v3-heavy.md -->
- **Every command now goes through auto mode's check.** Your project's settings no longer hold a list of commands that skipped the check (that list let a deploy or a branch delete through unchecked). If you use auto mode, nothing changes in how you work. If you don't, Claude asks you before more commands. The settings also stop the agent from skipping your project's commit checks. Now built into Claude Code: auto mode checks every command before it runs and blocks the risky ones. Ownercode still adds: the rule that the agent never reads your secret files, and the rule that it never skips your commit checks. <!-- paid/starter/.claude/settings.json; tasks/archive/137-CODE-rules-cleanup-v3-heavy.md; proof: https://code.claude.com/docs/en/permission-modes, https://code.claude.com/docs/en/auto-mode-config -->

### What you must do
- Update the plugin as usual.

## 0.40.0-free (2026-12-20)

### For you, the owner
- **Far fewer safety stops: Ownercode keeps one guard, for your live data.** The agent no longer stops itself on skipped git checks, discarded work, merge shortcuts, secret files, other programs or git settings, and nothing re-tests the guards at every session start or checks them on every message you send. The one guard left blocks wiping your live database, emptying a live table or deleting your live site. Now built into Claude Code: auto mode, the default on paid plans, blocks force pushes, deleting files that were there before the session, and sending secrets out of your project. Ownercode still adds: a guard on your live customer data and live site. <!-- paid/hooks/guards.mjs, paid/hooks/self-check.mjs, paid/hooks/hooks.json, paid/free-pack/starter/AGENTS.md, tasks/archive/136-CODE-cut-safety-and-slow-steps.md; proof: https://code.claude.com/docs/en/auto-mode-config (default block list), https://claude.com/resources/articles/auto-mode-default-in-claude-code -->
- **A turn ends when the work is done.** Re-running every ticked task check and holding the reply until the task page was published are gone; the task page is refreshed once, when a task closes. <!-- paid/hooks/hooks.json, paid/skills/tasks/SKILL.md -->
- **Your project's settings are simpler.** Deleting files no longer asks you first; the settings keep one rule: the agent never reads your secret files. <!-- paid/starter/.claude/settings.json -->
- **One session can work through several tasks.** The agent no longer tells you to start a new session after each task, no longer commits a task file on its own before starting, and writes a plan only for a bigger task. <!-- paid/skills/tasks/SKILL.md, paid/free-pack/starter/AGENTS.md -->
- **Fewer stops around tasks.** A new task no longer waits for your OK and no longer gets its own save, and closing a task no longer writes a change log entry. <!-- paid/skills/tasks/SKILL.md -->
- **Ownercode is for Claude Code only from this version.** If you use Ownercode in Claude Code, nothing changes in how you work, and your install page and emails show the Claude steps only. If you use it in OpenAI Codex: the version before this one was the last that works there. Codex updates plugins by itself when it starts, and this version has no Codex part, so expect the Ownercode skills and the guard to stop loading in Codex. Your project and every file Ownercode wrote stay yours and are not touched. To keep the guard and the updates, open the same project in Claude Code and install Ownercode there from your same link. <!-- task 111 (decided 2026-12-08, carried over from pull request 96 in task 136); scripts/paid.mjs, paid/free-pack/starter/AGENTS.md, paid/free-pack/skills/start/SKILL.md, paid/free-pack/README.md, paid/delivery/steps.mjs, paid/delivery/worker.mjs -->
- **Your project's old Codex settings files are cleaned up for you.** Ownercode used to write two Codex files into each project (`.codex/hooks.json` and `.codex/rules/ownercode.rules`). The next update of your project's Ownercode files removes each one you never changed. One you changed is kept, named once, and is yours to keep or delete. No other file is ever removed. <!-- paid/package-scripts/starter.mjs, paid/skills/update-ownercode/SKILL.md -->

### What you must do
- In Claude Code: update the plugin as usual.
- In Codex: move to Claude Code and install Ownercode there from your same link. Ownercode no longer loads in Codex after this update.

## 0.39.0-free (2026-12-19)

### For you, the owner
- Nothing changed in Ownercode Free. This version only keeps Free numbered with Pro 0.39.0, whose new content map is Pro only.

### What you must do
- Nothing.

## 0.38.0-free (2026-12-18)

### For you, the owner
- Nothing changed in Ownercode Free. This version only keeps Free numbered with Pro 0.38.0, whose new search checks (Cloudflare's crawler setting, Bing and ChatGPT AI numbers, what AI says about your business) are Pro only.

### What you must do
- Nothing.

## 0.37.0-free (2026-12-17)

### For you, the owner
- Nothing changed in Ownercode Free. This version only keeps Free numbered with Pro 0.37.0, whose new missing-word check in the search measure is Pro only.

### What you must do
- Nothing.

## 0.36.0-free (2026-12-16)

### For you, the owner
- Nothing changed in Ownercode Free. This version only keeps Free numbered with Pro 0.36.0, whose world-class bar for design, build and review is Pro only.

### What you must do
- Nothing.

## 0.35.0-free (2026-12-14)

### For you, the owner
- Nothing changed in Ownercode Free. This version only keeps Free numbered with Pro 0.35.0, whose new search measure map grid is Pro only.

### What you must do
- Nothing.

## 0.34.0-free (2026-12-12)

### For you, the owner
- **Updating your project's Ownercode files no longer interrupts your work or waits on you.** A busy session hands the update to a separate session of its own and goes on with its work, and the update always finishes in one go: files you changed are kept as they are, and what the kit changed in them is listed for you to take or leave. <!-- paid/package-scripts/starter.mjs, paid/hooks/project-notes.mjs, paid/skills/update-ownercode/SKILL.md -->

### What you must do
- In Claude Code: nothing. Update the plugin as usual.
- In Codex: move to Claude Code and install Ownercode there from your same link. Ownercode no longer loads in Codex after this update.

## 0.33.0-free (2026-12-07)

### For you, the owner
- **Ownercode has an icon.** The Dirty Work Software mark shows next to it in the Claude app's plugin list. <!-- paid/free-pack/icon.png -->

### What you must do
- Nothing. Update the plugin as usual.

## 0.32.0-free (2026-12-07)

### Behind the scenes
- Nothing changes in Ownercode Free in this release; the version moves with Pro. <!-- scripts/paid.mjs -->

### What you must do
- Nothing. Update the plugin as usual.

## 0.31.0-free (2026-12-07)

### For you, the owner
- **Rule fixes now reach the projects you already have.** Your AGENTS.md has your own part on top (with a new "This project's own rules" section, which wins) and the kit's rules in a marked block below. Each update replaces only the kit's block and keeps every line of yours. The first update after this one moves your AGENTS.md to the new layout once. <!-- paid/free-pack/starter/AGENTS.md, paid/package-scripts/starter.mjs -->
- **Claude project threads see your project's rules and updates** as soon as the repo turns up in the thread, and the first question of a session is checked against your project's question rule before it reaches you. <!-- paid/hooks/repo-check.mjs, paid/hooks/decision-check.mjs -->
- **A Pro-only ask no longer holds up your work.** Ask Ownercode Free for something only Pro does and it says so in one line, once, then helps with it as a normal task. A plain request to build or fix something is just a task. <!-- paid/free-pack/skills/pro-only/SKILL.md -->
- **The plugin explains itself.** Its own README now lists every file it writes, every script it runs and that it sends no data anywhere. <!-- paid/free-pack/PLUGIN-README.md -->

### What you must do
- Nothing. Update the plugin as usual.

## 0.30.0-free (2026-12-04)

### For you, the owner
- **Old helper names are updated for you.** When you update a project, the update step now also renames the old build helper to its two new kinds, one for routine work and one for hard work. <!-- paid/skills/update-ownercode/SKILL.md -->

### What you must do
- Nothing. Update the plugin as usual.

## 0.29.0-free (2026-12-03)

### For you, the owner
- **Ownercode is used from the first message.** Every session is now told at its start that Ownercode is on and where your project's rules are, also when it starts outside the project's folder. <!-- paid/hooks/self-check.mjs -->
- **"Ready" means you can open it.** The agent no longer tells you work is ready or ready for review without the link, or the place, where you can open it. A check at the end of each reply sends it back once when it does. <!-- paid/free-pack/starter/AGENTS.md, paid/hooks/handoff-check.mjs -->

### What you must do
- Nothing. Update the plugin as usual. Projects pick up the new rule the next time the update-ownercode skill runs.

## 0.28.0-free (2026-12-03)

### For you, the owner
- Nothing changes in Ownercode Free in this release. (Pro drops its own long-session handoff now that Claude Code does it by itself.)

### What you must do
- Nothing.

## 0.27.0-free (2026-12-03)

### For you, the owner
- **"Doing now" means now.** When the agent ends a reply with "Doing now", it has to start that step in the same reply, before it stops. <!-- paid/free-pack/starter/AGENTS.md -->

### What you must do
- Nothing.

## 0.26.0-free (2026-12-02)

### For you, the owner
- **The agent does every step it can before it hands you one.** A step comes to you only when a tool was tried and refused, or when no tool can reach it (your own sign-in or passkey, a payment, a password, a choice only you can make). It no longer stops because of its own reading of a company's terms or policies, and in Claude Code a check at the end of each reply sends it back once when a step looks like something it could do itself. <!-- paid/free-pack/starter/AGENTS.md, paid/hooks/handoff-check.mjs -->

### What you must do
- Nothing.

## 0.25.0-free (2026-12-02)

### For you, the owner
- Nothing changes in Ownercode Free in this release. (Pro adds optional suggestion buttons above the message box.)

### What you must do
- Nothing.

## 0.24.4-free (2026-12-02)

### For you, the owner
- Nothing changes in Ownercode Free in this release. (Pro's long-session handoff now follows the point where Claude Code shrinks a session's memory by itself.)

### What you must do
- Nothing.

## 0.24.3-free (2026-12-02)

### For you, the owner
- **Replies say what the agent did.** The first line now says what was done, as an action, and the 🔴 mark shows whenever anything in the job still waits on you. A report of finished work has three short lines: the job, what the agent did, and where it stands.
- **Less noise, plainer words.** Replies leave out checks, file names and version numbers unless you must act on them, and developer words like "branch" or "deploy" become what happened.

### What you must do
- In each project, ask the agent to "update the Ownercode files in this project". That brings the new reply rule into its `AGENTS.md` and keeps every change you made.

## 0.24.2-free (2026-12-02)

### For you, the owner
- **Replies from the agent are plainer.** Each reply now starts with a mark that tells you at a glance where things stand: 🟢 done, 🟡 still working, 🔴 needs you. Then the answer in everyday words, bad news first. It ends with one thing: the next step the agent is already doing, one yes-or-no question for a real choice, or numbered steps only you can do.
- **Choices come with a better option when there is one.** When the agent asks you to choose, each option now says plainly what you gain and what it costs you, and the agent first looks for one clean option that gets the best of all of them.

### What you must do
- In each project, ask the agent to "update the Ownercode files in this project". That brings the new reply rule into its `AGENTS.md` and keeps every change you made.

## 0.24.1-free (2026-12-02)

### For you, the owner
- **Ownercode works better in Claude Code cloud sessions.** A cloud session no longer gets a false note at its start that tells the agent to switch to the main branch: a cloud session must work on its own branch.
- **The task page check no longer stops a cloud session.** A cloud session has its own tools to publish the task page, which the end-of-session check did not know, so it stopped the session twice with a request for a tool that is not there. In a cloud session it now prints one line and lets the session end, and the tasks skill names the cloud tools.

### What you must do
- Nothing.

## 0.24.0-free (2026-12-02)

### For you, the owner
- **Four safe commands no longer stop the agent.** The safety guards now let these through: a forced delete of a branch whose work is kept elsewhere, `git clean` on build output that git ignores, a delete in a local test store, and a first copy of a settings template. A delete of work kept nowhere else, a live delete, and a command that could show a key stay blocked.
- **Install steps checked on a clean computer.** They now name the Continue box and say that Ownercode does not run in Claude Projects cloud threads.

### What you must do
- Nothing.

## 0.23.0-free (2026-12-02)

### For you, the owner
- **First release of Ownercode Free.** Free and Pro are one plugin, `ownercode`, installed from your own link; buying Pro with the same email turns that link into Pro. One command organizes any project: the rules (`AGENTS.md`, read by Claude Code and Codex), a `docs/` folder, a task list in `tasks/` with an optional web page that shows it, and nine safety guards that stop the mistakes you cannot undo. The `update-ownercode` skill brings in newer files later and never overwrites one you changed.

### What you must do
- Nothing.
