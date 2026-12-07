---
name: update-ownercode
description: Use when a message says Ownercode was updated, or the owner asks to update the kit's files in this project. Brings in newer starter files and never overwrites a file the owner changed.
---

# Update the Ownercode files in this project

The plugin updates itself. The files it wrote into this project (`AGENTS.md`,
the settings, `docs/`, `tasks/README.md`) change only when this runs.

1. The plugin root is two levels above this skill's folder (the folder that
   holds this SKILL.md). Read its `CHANGELOG.md`, from the plugin's version
   down to the one in `.ownercode/version`. Tell the owner, in plain words, what
   changed and each thing they must do. Then run, from the project root:
   `node "<plugin-root>/scripts/starter.mjs" sync`
2. Files the owner never edited are replaced, and new files are added. Tell the
   owner which, in one line each.
3. For each `CHANGED BY YOU, NOT OVERWRITTEN` file, the output shows exactly
   what the kit changed. When a change only replaces kit text their copy
   still holds word for word (a kit rule in `AGENTS.md`, such as "Replies
   to the owner"), bring it in without asking and say so in one line. For
   a change that touches text they wrote, explain it in plain words and ask
   with the question tool whether to bring it into their copy. Make only the edits they
   approve, by hand, keeping everything they wrote. Then run
   `node "<plugin-root>/scripts/starter.mjs" accept <file>`
   so sync stops reporting it.
4. Run sync again. It must print `Up to date`. Commit with the `ship` skill (its commit step).
5. **Old plugin name.** Free and Pro became one plugin, `ownercode`, after 0.23.0 (Pro was `ownercode-pro`). Sync renames it by itself in the starter files (and their base copies), `.claude/settings.local.json`, and the top level of `docs/` and `tasks/`: `ownercode-pro:<name>` becomes `ownercode:<name>`, and `ownercode-pro@ownercode-pro` becomes `ownercode@ownercode`; it prints each file as `renamed`. Do the same by hand in the project's other files that name it (scripts, deeper `docs/` folders), never in `tasks/archive/`. The `.ownercode-pro/` folder keeps its name.
6. **Old skill names.** The first release after 0.22.0 gave the skills and helper agents plain names. Search the project's own files that sync did not replace (the owner's `AGENTS.md` or `CLAUDE.md` when they changed it, `docs/`, `tasks/`, `.ownercode-pro/`, scripts) for the old names below, with or without an `ownercode-pro:` or `ownercode:` prefix, and replace each with its new name. Leave closed tasks in `tasks/archive/` as they are: they are history. Show the owner the list of files you changed in one line.

| Old name | New name |
|---|---|
| abstraction-police | trim-code |
| arch-guard | structure-check |
| changelog | what-changed |
| component-builder | build-ui |
| credential-scoping | keys-and-passwords |
| decision-interview | business-interview |
| design-system | design |
| first-time-user (skill) | new-customer-test |
| first-time-user (agent) | new-customer-tester |
| handoff (skill) | save-and-resume |
| human-steps | your-steps |
| learn | lessons |
| monitor | site-health |
| orchestrator | project-manager |
| page-template | build-pages |
| pre-deploy | launch-check |
| search-research | local-seo-plan |
| security-audit | security-check |
| seo-audit | seo-check |
| sync | update-ownercode |
| systematic-debugging | fix-bugs |
| usage-meter | cost-check |
| video | marketing-video |
| worker-endpoint | build-backend |
| setup | start (its first step) |
| lane (agent), builder (agent, until 0.29.0) | builder-light (routine building) or builder-heavy (hard building, tricky bugs) |
| critic (agent) | final-review |
| goldfish-* (agents) | plan-review-* |
| security-hunter, security-refuter (agents) | security-finder, security-double-check |

The `microsite` skill left the product in the same release.
