# Lessons

Append one entry per owner correction, one per bug that reached users (the `site-health` skill's fix tasks ask for it, with an `incident:` line), and one per confirmed cause of a failed check that can come back (the `project-manager` skill and `/lessons week` write these). Grep by topic before non-trivial work. The critic reads every `incident:` entry before it reviews a change.

First look for the line of "How to work here" in `AGENTS.md`, or the rule, that the correction belongs to. Log observations separately. Add or expand a standing rule only on explicit human request or after two distinct documented incidents of the same problem. When a lesson recurs twice, first ask if the rule is wrong or too wide, and loosen, merge or retire it; write a hook only for a real limit or for a check a machine can run. The `lessons` skill, mode `prune rules`, does this for the whole set.

Format:

```
### YYYY-MM-DD
mistake: [what went wrong]
wanted: [what the owner wanted, in their words where there are any, with the date]
protects: [who or what, from what; the purpose a later session reads the rule for]
not-when: [where the rule does not apply]   (leave out when there is none)
belongs-to: [a line 1 to 6 of "How to work here", or an existing rule; `observation` for a single case, or `new rule` with its scope and the human request or two distinct incident references]
enforced-by: [hook/skill/doc/test file]   (or `advisory: true`)
incident: [the monitor signature]   (only for a bug that reached users)
```

---
