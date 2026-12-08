# Ownercode Free changelog

Newest first. Each release says what changed and what you must do. After an update, ask the agent: "What changed in Ownercode Free, and what must I do?"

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
