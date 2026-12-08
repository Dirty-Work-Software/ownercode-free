# Ownercode Free

By Dirty Work Software. https://ownercode.dev

Ownercode Free organizes any project for Claude Code. One command writes the rules your agent follows, a `docs/` folder and a task list it works from one task at a time. Nine safety guards stop the mistakes you cannot undo: thrown-away work, a skipped check, a password or key shown on screen, a deleted database.

It works in Claude Code (terminal, IDE and the desktop app's Code tab) and in Cowork. Chat loads the skills but not the safety guards.

## Install

In the Claude app, open Plugins, search for Ownercode and add it. In a terminal:

```
claude plugin install ownercode --marketplace Dirty-Work-Software/ownercode-free
```

## Use it

Open your project folder and send `/ownercode:start`. It shows you the list of files it wrote and asks what you want done first. After that, start each session with `/ownercode:tasks next`.

Three things to try:

1. "Set up Ownercode in this project." Writes the rules, the docs folder and the task list, then asks what to do first.
2. "Add a task: the contact form should email me a copy of each message." Writes the task file with its checks; it does not start the work.
3. "What should I work on next?" Picks the next task, plans it with you, and ticks each check only when its proof has run.

## What it writes into your project

Only when you run `/ownercode:start` (or `/ownercode:update-ownercode` later), and it never overwrites a file you changed:

- `AGENTS.md` (the rules your agent follows) and `CLAUDE.md` (points to it)
- `docs/README.md`, the `tasks/` folder (task list, lessons, an optional task page) and `.ownercode/`
- `.gitignore` and `.gitattributes`
- `.claude/settings.json`: permission lists for Claude Code (git, pnpm and local Cloudflare Wrangler commands and edits in the usual project folders allowed; `rm -r` and `rm -f` ask first; reading `.env` and other secret files denied), one hook that warns when the guards are not running, and `enabledPlugins` for Ownercode
- `.codex/` settings, for people who also use OpenAI Codex

Every file is plain text you can read and change. Remove a line you do not want, and Ownercode keeps your version.

## What it runs

The plugin's hooks run small Node.js scripts from the plugin folder. All of them are readable source in `hooks/`.

- **Before each shell command** (`guards.mjs`): the nine safety guards. A blocked command gets the reason and a safe way to do it. They block a forced reset or discard of unsaved work, a skipped git check (`--no-verify`), an `--admin` merge, printing or committing a secret, deleting live cloud data or a live site, closing another project's program, changing git settings for the whole computer, and rewriting a database change that already ran.
- **At session start** (`self-check.mjs`): checks that the guards work, and adds one short note that Ownercode is on and where the project's rules are.
- **After a task file is edited** (`task-page-refresh.mjs`): refreshes the task page data, only in a project that turned the task page on.
- **When the agent ends a reply**: `proof-check.mjs` runs the check command written after a ticked item in the task in progress (a command you or the agent wrote in your own task file, run through the same guards); `task-page-check.mjs` reminds the agent to update the task page; `handoff-check.mjs` asks the agent to do itself any step a tool can do before handing it to you.

Turn all the guards off with `OWNERCODE_GUARDS=off` in the environment Claude Code starts in, or for one repository with a committed `.ownercode/own-guards` file.

## Your data

Ownercode makes no network requests, sends nothing to Dirty Work Software or anyone else, and collects no data. Its scripts read your project folder and run `git` on your computer. The optional task page is a private Artifact that Claude makes in your own Claude account; switch it off with the plugin setting "Show my tasks on a web page". Small marker files go in your computer's temporary folder.

## Help and security reports

Email support@dirtyworksoftware.com for help or to report a security problem. We read every message.

Ownercode Pro, a paid plugin, plans and builds the business app too, from a plan to a live site: https://ownercode.dev

## License

PolyForm Shield 1.0.0: use it for anything, run your business on it and share it, but do not sell a rival kit. The files it writes into your project are yours, with no conditions.
