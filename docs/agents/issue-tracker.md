# Issue tracker: Linear

Issues and specs for this repo live in Linear workspace `jennymaeleidig` (https://linear.app/jennymaeleidig), team `Jennymaeleidig` (key `JEN`), project `x86-soundscape` (`P-JEN-1`). Use the user-level `linear_jennymaeleidig` MCP server; sign in with `pi mcp login linear_jennymaeleidig` if its connection needs authentication. Shared Linear conventions live in the `linear-tracking` skill.

Issue identifiers look like `JEN-123`. Refer to issues by identifier in conversation, not UUID. Tool inputs that take entity references (project, parent, assignee, labels, relations) need UUIDs — resolve identifiers with `RetrieveEntities` / `SearchEntities` and the current user with `GetCurrentUser` / `ListUsers`.

## Workspace state (team `JEN`)

- **Statuses**: `Backlog` (default intake), `Todo`, `In Progress`, `In Review`, `Done`, `Canceled`, `Duplicate`. Native triage is not enabled on team `JEN`; triage is `Backlog` + `Needs Triage`.
- **Priority**: `0` None, `1` Urgent, `2` High, `3` Medium, `4` Low.
- **Labels**: category `Bug`, `Feature`, `Improvement`; triage `Needs Triage`, `Needs Info`, `Agent Ready`, `Human Only`; wayfinder group `Wayfinder` with `Wayfinder › Map`, `Wayfinder › Research`, `Wayfinder › Prototype`, `Wayfinder › Grilling`, `Wayfinder › Task`.
- **Triage role mapping**: see `docs/agents/triage-labels.md`.

## Conventions

- **Create**: `CreateIssue` with team `JEN`, project `x86-soundscape`, markdown description, state (`Backlog` unless specified), labels, and priority.
- **Read**: `RetrieveEntities` by identifier (e.g. `JEN-5`), including comments and relations when they matter; list with `ListIssues` filtered by team, project, state, or label.
- **Sub-issue**: set the child's `parent` to the parent issue through `CreateIssue` / `UpdateIssue`. If parentage cannot be set, put `Part of JEN-<parent>` at the top of the description.
- **Blocking**: use native relations (`isBlockedBy` / `isBlocking`) through `CreateIssue` / `UpdateIssue`. A ticket is unblocked when every blocker is `Done`, `Canceled`, or `Duplicate`; count only non-terminal blockers. Fallback: `Blocked by: JEN-1, JEN-2` at the top of the description.
- **Comment**: `PostComment` with the issue identifier and markdown body; read comments when the conversation matters.
- **Update labels / state / assignee**: `UpdateIssue` with incremental add/remove label operations (not full-set replacement), `state`, or assignee set to the current user ID (from `GetCurrentUser`). Inspect labels with `ListIssueLabels` before creating any.
- **Close**: post the explanation with `PostComment`, then set state `Done`, `Canceled`, or `Duplicate` (with a duplicate relation) via `UpdateIssue`.
- **Projects and teams**: the repo's issues belong to the `x86-soundscape` project in team `JEN`, workspace `jennymaeleidig`. File issues only in the user's own workspace; do not file into other projects such as `portfolio` unless the user explicitly asks.

## Pull requests as a triage surface

**PRs as a request surface: no.** Linear is the source of truth for requests and issues; GitHub PRs on `jennymaeleidig/x86-soundscape` are linked code artifacts, not an external triage queue.

## When a skill says "publish to the issue tracker"

Create a Linear issue in team `JEN` and project `x86-soundscape` using `CreateIssue`, following **Create** above.

## When a skill says "fetch the relevant ticket"

Read it with `RetrieveEntities` by identifier, including comments and relations when relevant, as in **Read** above.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single parent Linear issue with **child** sub-issues as decision tickets. Wayfinder labels live in the single-select **`Wayfinder`** label group (API/UI names appear as `Wayfinder › Map` etc.):

| Role in `/wayfinder` | Linear label | Meaning |
| --- | --- | --- |
| `wayfinder:map` | `Wayfinder › Map` | Planning map parent issue (Destination / Notes / Decisions / Fog / Out of scope) |
| `wayfinder:research` | `Wayfinder › Research` | AFK research ticket |
| `wayfinder:prototype` | `Wayfinder › Prototype` | HITL prototype ticket |
| `wayfinder:grilling` | `Wayfinder › Grilling` | HITL grilling ticket |
| `wayfinder:task` | `Wayfinder › Task` | HITL or AFK task ticket unblocking a decision |

- **Map**: a Linear issue in `x86-soundscape` with label `Wayfinder › Map`.
- **Child ticket**: a sub-issue created with `parent` set to the map and one of the wayfinder labels. Do not apply triage or category labels to wayfinder tickets.
- **Blocking**: native blocked-by relations via `CreateIssue` / `UpdateIssue`.
- **Frontier query**: child sub-issues of the map that are not `Done`, `Canceled`, or `Duplicate`; drop any with a non-terminal blocker or an assignee; first in order wins.
- **Claim**: resolve the current user ID (from `GetCurrentUser`), set the assignee to it, and set state `In Progress` before starting work.
- **Resolve**: comment the answer, set state `Done` (or `Canceled` when ruling out of scope), and append a context pointer (gist + link) to the map's Decisions so far.
