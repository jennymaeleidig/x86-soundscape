# Triage Labels & Linear Status Mapping

The engineering skills use canonical category and triage roles. In this repo (Linear workspace `jennymaeleidig`, team `JEN`) they map to Linear's native workflow statuses and the labels below. Native triage is not enabled on team `JEN`, so `needs-triage` uses `Backlog` + `Needs Triage`.

## Category roles

| Role in skills | Label in Linear | Meaning |
| --- | --- | --- |
| `bug` | `Bug` | Something is broken |
| `enhancement` | `Feature` / `Improvement` | New capability (`Feature`) or refinement (`Improvement`) |

## Triage state roles

| Role in skills | Linear status + label | Meaning |
| --- | --- | --- |
| `needs-triage` | `Backlog` + `Needs Triage` | Maintainer needs to evaluate this issue |
| `needs-info` | `Backlog` + `Needs Info` | Waiting on reporter for more information |
| `ready-for-agent` | `Todo` + `Agent Ready` | Fully specified, ready for an AFK agent |
| `ready-for-human` | `Todo` + `Human Only` | Requires human implementation, judgment, or manual access |
| `wontfix` | `Canceled` (or `Duplicate` with a duplicate relation) | Will not be actioned; no label needed |

## Linear rules

- Apply at most **one** category label (`Bug`, `Feature`, or `Improvement`) and **one** triage routing label (`Needs Triage`, `Needs Info`, `Agent Ready`, or `Human Only`) while an issue is open.
- Remove the previous triage routing label when transitioning states; clear routing labels once work moves to a terminal state (`Done`, `Canceled`, or `Duplicate`).
- Discover existing labels with `ListIssueLabels` and update with incremental add/remove operations; do not create prefixed or near-duplicate labels.
- When a skill says "apply the AFK-ready triage label" (e.g. `/to-spec`, `/to-tickets`), set state `Todo` and add label `Agent Ready`.
