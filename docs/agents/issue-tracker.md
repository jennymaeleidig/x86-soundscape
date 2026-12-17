# Issue tracker: Linear

Issues and specs for this repo live in **Linear** and are managed via the `linear_jennymaeleidig` MCP server.

- **Workspace**: `jennymaeleidig` (`https://linear.app/jennymaeleidig`)
- **Team**: `Jennymaeleidig` (key: `JEN`)
- **Project**: `x86-soundscape` (`P-JEN-1`)

Always scope reads and writes to team `Jennymaeleidig` and project `x86-soundscape` unless instructed otherwise.

## Linear Board & Metadata Standards

Use Linear's native fields instead of simulating board columns or relations with labels or body text:

- **Statuses (Kanban columns)**:
  - `Triage` *(type `triage`, once enabled in Team Settings > Triage)* — unreviewed intake queue
  - `Backlog` — unprioritized / awaiting refinement or more information
  - `Todo` — prioritized and ready to pick up
  - `In Progress` — actively being worked on (assign to `"me"` when claiming)
  - `In Review` — PR open / awaiting review
  - `Done` — completed
  - `Canceled` — won't do / out of scope (replaces `wontfix`)
  - `Duplicate` — duplicate of another issue (set `duplicateOf`)
- **Priority**: `0` None, `1` Urgent, `2` High, `3` Medium, `4` Low.
- **Type labels**: `Bug`, `Feature`, `Improvement`.
- **Triage / routing labels**: see `docs/agents/triage-labels.md`.

## Conventions

- **Create an issue**: `save_issue` with `team: "Jennymaeleidig"`, `project: "x86-soundscape"`, `title`, `description` (Markdown), `state` (default `"Backlog"` or `"Todo"`), `labels`, and `priority`.
- **Read an issue**: `get_issue` with `id` (e.g. `JEN-5`), `includeRelations: true`, plus `list_comments` with `issueId`.
- **List issues**: `list_issues` with `team: "Jennymaeleidig"`, `project: "x86-soundscape"`, and optional `state`, `label`, `assignee`, or `parentId` filters.
- **Sub-issues**: `save_issue` with `parentId: "<parent-id>"` (e.g. `JEN-12`).
- **Blocking**: use native Linear relations via `save_issue` (`blockedBy: ["JEN-10"]`, `blocks: ["JEN-12"]`, or `removeBlockedBy` / `removeBlocks`). An issue is unblocked when every `blockedBy` issue is in a `completed` (`Done`) or `canceled` (`Canceled` / `Duplicate`) state.
- **Comment on an issue**: `save_comment` with `issueId` and `body`.
- **Update labels / state / assignee**: `save_issue` with `id` and `addLabels` / `removeLabels` (prefer incremental edits over `labels`, which replaces the full set), `state`, or `assignee` (`"me"`).
- **Close / won't fix**: post the explanation with `save_comment`, then update `state` via `save_issue` to `"Done"`, `"Canceled"`, or `"Duplicate"` (with `duplicateOf`).

## Pull requests as a triage surface

**PRs as a request surface: no.** Linear is the source of truth for requests and issues; GitHub PRs on `jennymaeleidig/x86-soundscape` are linked code artifacts, not an external triage queue.

## When a skill says "publish to the issue tracker"

Create a Linear issue in team `Jennymaeleidig` and project `x86-soundscape` using `save_issue`.

## When a skill says "fetch the relevant ticket"

Read it with `get_issue` (`includeRelations: true`) and `list_comments`.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single parent Linear issue with **child** sub-issues as decision tickets. Wayfinder labels live in the single-select **`Wayfinder`** label group on Linear:

| Role in `/wayfinder`   | Linear label (`Wayfinder` group) | Meaning |
| ---------------------- | -------------------------------- | ------- |
| `wayfinder:map`        | `Map`                            | Planning map parent issue (Destination / Notes / Decisions / Fog / Out of scope) |
| `wayfinder:research`   | `Research`                       | AFK research ticket |
| `wayfinder:prototype`  | `Prototype`                      | HITL prototype ticket |
| `wayfinder:grilling`   | `Grilling`                       | HITL grilling ticket |
| `wayfinder:task`       | `Task`                           | HITL or AFK task ticket unblocking a decision |

- **Map**: a Linear issue in `x86-soundscape` with the `Map` label (`Wayfinder` group).
- **Child ticket**: a sub-issue created with `parentId: "<map-id>"` and one of `Research`, `Prototype`, `Grilling`, or `Task`. Do not apply triage routing labels like `Agent Ready` to wayfinder decision tickets.
- **Blocking**: native `blockedBy` relations via `save_issue`.
- **Frontier query**: `list_issues` with `parentId: "<map-id>"` (excluding `Done`, `Canceled`, `Duplicate`), drop any issue with an open `blockedBy` relation or an `assignee`; first in order wins.
- **Claim**: `save_issue` with `id`, `assignee: "me"`, `state: "In Progress"` before starting work.
- **Resolve**: post the answer via `save_comment`, set `state: "Done"` via `save_issue` (or `Canceled` when ruling out of scope), and append a context pointer (gist + link) to the map's `Decisions so far`.
