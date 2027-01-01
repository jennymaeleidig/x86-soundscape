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

Run these checks locally before opening a pull request:

- `npm run pretty:check` — verify formatting without modifying files
- `npm run pretty` — auto-format files with Prettier
- `npm run lint` — run ESLint across TypeScript and HTML files
- `npm test` — run unit tests
