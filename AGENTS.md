## Agent skills

### Issue tracker

Linear (`jennymaeleidig` / `JEN`, project `x86-soundscape`) via the `linear_jennymaeleidig` MCP. See `docs/agents/issue-tracker.md`.

### Triage labels

Maps skill triage roles to Linear statuses (`Backlog`, `Todo`, `Done`, `Canceled`, `Duplicate`) and labels (`Bug`, `Feature`, `Improvement`, `Needs Triage`, `Needs Info`, `Agent Ready`, `Human Only`); native triage is off, so `needs-triage` is `Backlog` + `Needs Triage`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context — one `GLOSSARY.md` + `docs/adr/` at repo root. See `docs/agents/domain.md`.

### Coding standards

Read `CODING_STANDARDS.md` before writing or reviewing code.

### Local verification

Run the same checks as `.github/workflows/ci.yml` before pushing:

- `npm run pretty:check` — verify formatting without modifying files (`npm run pretty` to auto-format)
- `npm run lint`
- `npm run check:docs`
- `npm run test:coverage`
- `npm run build -- --stats-json` (also runs `postbuild` to copy and verify `404.html`)
- `npm run check:bundle`
