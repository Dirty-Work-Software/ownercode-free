# Tasks

One file per task. This folder is how work survives across sessions. A session's memory dies when it ends; the task file does not.

## Why

A Claude Code session has a context limit. Medium and large projects will not fit in one session. So: every piece of work gets a task file. A session reads its task, does the work, updates the task, and ends. The next session reads the updated task and continues. No session needs to remember what another session did.

## File format

`tasks/NNN-KIND-short-slug.md`. `NNN` is a three-digit number that only goes up. `KIND` is `CODE`, `CONTENT`, `CONFIG`, or `CHORE`. The slug is three to six words.

```markdown
---
id: 003-CODE
title: "Contacts list screen"
kind: code               # code | content | config | chore
status: pending          # pending | in_progress | blocked | skipped | done | cancelled
priority: high           # high | medium | low
depends_on: [002-CODE]   # task ids that must be done first, or []
scope: "src/components/ContactList.tsx, src/pages/app/contacts.astro, functions/api/contacts.ts"
created: 2026-09-21
updated: 2026-09-21
---

## In Plain English
Two or three sentences a non-coder understands. What this gives the owner when done.

## Owner rules
What the owner decided that this task must follow, copied word for word from the interview or the plan: prices, what a button charges, schedules, who may see what. Write "none" if nothing applies. The builder follows these exactly and asks about anything they do not cover. When one of them blocks a better design, the builder shows the owner the better option and asks if the rule still stands (`AGENTS.md`, "An owner rule is not a wall").

## Description
What needs to happen and why. Enough that a fresh session with no memory can start.

## Acceptance Criteria
- [ ] Each line is one checkable thing. Tick it only with proof (a command that passed, a URL that renders).
- [ ] The build passes. check: `pnpm run build`   (tick it, and Claude Code re-runs the command at each turn end until the task closes)
- [ ] One smoke test covers the new screen or endpoint.

## Notes
### 2026-09-21
Dated entries. What was tried, what failed, what was decided, what the next session should do first.
```

## Kinds

| kind | Covers |
|---|---|
| `code` | Screens, endpoints, migrations, scripts, skills, hooks. The artifact is source code. |
| `content` | Website pages, copy, images. The artifact is words or media. |
| `config` | Things outside the repo: Cloudflare dashboard, DNS, a third-party account. Usually needs the owner. |
| `chore` | Cleanup, docs, dependency bumps. No new feature. |

## Statuses

| status | Meaning |
|---|---|
| `pending` | Ready to pick up, or waiting on `depends_on`. |
| `in_progress` | A session is on it now. Only one task is in progress at a time. |
| `blocked` | Waits on the owner (an account, a key, a real file). Notes say what for. the `tasks` skill (mode next) does not offer it. |
| `skipped` | The owner said "skip" or "not now". the `tasks` skill (mode next) does not offer it until the owner asks for it by number. |
| `done` | Every acceptance criterion is ticked with proof. File moves to `tasks/archive/`. |
| `cancelled` | Not wanted any more. Say why in Notes. File moves to `tasks/archive/`. |

## Workflow

1. Start a session. Run the `tasks` skill, mode next. It picks the highest-priority pending task with no unmet dependencies and shows it to you.
2. The session sets `status: in_progress`, bumps `updated`, and works only inside `scope`.
3. As it works, it ticks criteria with proof and adds a dated Notes entry for anything a future session must know.
4. If the session must stop before done (context is full, a decision is needed, a blocker appeared): it writes a Notes entry that starts with `NEXT:` and the exact next action, leaves status `in_progress`, commits the task file with the work, and runs the `save-and-resume` skill.
5. When every criterion is ticked, the `tasks` skill (mode close) moves the file to `tasks/archive/` with `status: done`, and commits.
6. New work found mid-task does not get done mid-task. It gets a new task file through the `tasks` skill (mode new), and the current task carries on.

## Task page (optional)

A repo with a board page adds `tasks/board/board.config.json`:

```json
{ "url": "https://claude.ai/artifact/<id>", "page": "tasks/board/board.html", "sync": "node scripts/task-board.mjs", "files": { "board.json": "tasks/board/board.json" }, "inbox": ["requests", "answers"] }
```

`url` is the page's Artifact address, `page` its HTML file, `sync` the command that rebuilds its data, `files` the data published with it, `inbox` the page's collections you write to. The kit's own page is `tasks/board/board.html` with `node tasks/tasks.mjs page` as its sync and no inbox; the `tasks` skill makes the manifest the first time, unless the owner turned the task page off in the plugin's settings. A repo may bring its own page and sync script instead. With the file, Claude Code runs `sync` after each task file edit, and a session in the primary checkout that changed task files must read the inbox and publish the page before it stops (the `tasks` skill says how). A session in a git worktree (a helper) never reads or marks the inbox and never publishes; the check is silent there. With no file, nothing happens.

Many sessions at once (one project-manager, helpers in the same folder or in clones): add `"owner": "session"` to the file and claim the board from the publishing session with `git config ownercode.boardOwner <its session id>` (the `tasks` skill gives the exact command). Then only that session must read the inbox and publish; every other session ends with one printed line. The claim lives in `.git/config`, so it is never committed and a clone has none.

The sync command's contract: its summary goes to stdout, which stays hidden when it works. Anything a session must see (a warning, a task in no group, a missing dependency) goes to stderr: Claude Code shows it to the agent even when the command exits 0. A failure exits non-zero, and its last lines are shown.

## Rules

- One task per session. Two tasks in one session is how context runs out with both half done.
- A criterion is ticked with proof or it is not ticked. A criterion may end with check: and a command in backticks. A tick on such a criterion is the claim that the command passed; while the task is `in_progress`, Claude Code runs the command behind every ticked criterion when the session ends a turn, and a failing one blocks the stop with its output. Unticked criteria never run, so a half-done task can still stop to ask you something. A `NEXT:` note as the latest Notes entry (the handoff rule) lets the session stop anyway. The command goes through the kit's safety guards first.
- When the owner says "skip" (or "not now", "later") about a task that also holds work you can do now, move only the owner-only step (the launch, an account) to a new task and finish the rest. Otherwise, set `status: skipped`, add a dated note with their words, and commit. When a task waits on something only the owner can do, set `status: blocked` and say what it waits for. To bring one back, the owner names it; set it to `pending`.
- Never edit a task's `id` or filename. Numbers only go up. Next number = highest number in `tasks/` and `tasks/archive/` plus one. Take it with `node tasks/tasks.mjs next-number KIND-short-slug`: it creates the file at once, so two sessions never get the same number.
- `node tasks/tasks.mjs next`, `list`, `check` and `sql "<query>"` read every task's header in one call. Use them instead of opening each file. `check` says nothing when the folder is healthy.
- Never delete a task file. Cancel it.
- `tasks/lessons.md` is for corrections that became rules, for bugs that reached users (`incident:` entries, which the final review reads), and for confirmed causes of failed checks that can come back. It is not a task.
- A chunk that failed its check and went back for a fix gets a dated `RETURN:` record in its task's Notes (the project-manager writes it). `/lessons week` reads these records and turns the causes that can come back into lessons.
- `tasks/archive/` is history. Read it when you wonder why something is the way it is.
