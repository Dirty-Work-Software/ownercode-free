// Retired on 2026-12-20. It checked, on every message, that the Ownercode guards were still alive.
// Claude Code's own auto mode now does most of that job, and the plugin keeps only a small live-data
// guard. This file stays so a project whose settings still call it gets silence, not an error.
process.exit(0);
