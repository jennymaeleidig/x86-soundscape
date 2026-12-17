## Agent skills

### Issue tracker

Linear (`jennymaeleidig` / `JEN`, project `x86-soundscape`) via the `linear_jennymaeleidig` MCP. See `docs/agents/issue-tracker.md`.

### Triage labels

Maps skill triage roles to Linear statuses (`Canceled`, `Duplicate`) and labels (`Bug`, `Feature`, `Improvement`, `Needs Triage`, `Needs Info`, `Agent Ready`, `Human Only`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context — one `GLOSSARY.md` + `docs/adr/` at repo root. See `docs/agents/domain.md`.

### Coding standards

Read `CODING_STANDARDS.md` before writing or reviewing code.

### Stitch design system

`.stitch/DESIGN.md` is canonical and committed; the Stitch Canvas `DESIGN.md` is a published copy. Edit locally, push with `stitch save file DESIGN.md --file .stitch/DESIGN.md --etag <remote-etag>`, and after any Stitch agent turn re-fetch and reconcile remote `DESIGN.md` before overwriting either side. Canvas-only reference uploads under `reference/` are agent context, not repo sources.
