# Triage Labels & Linear Status Mapping

The engineering skills use canonical category and triage roles. In this repo, those roles map to Linear's native workflow statuses and Title Case labels.

## Category roles

| Role in skills | Label in Linear | Meaning |
| -------------- | --------------- | ------- |
| `bug` | `Bug` | Something is broken |
| `enhancement` | `Feature` / `Improvement` | New capability (`Feature`) or refinement (`Improvement`) |

## Triage state roles

| Role in skills | Linear status / label | Meaning |
| -------------- | --------------------- | ------- |
| `needs-triage` | Status `Triage` *(or `Backlog` + label `Needs Triage` if `Triage` is off)* | Maintainer needs to evaluate this issue |
| `needs-info` | Status `Backlog` *(or `Triage`)* + label `Needs Info` | Waiting on reporter for more information |
| `ready-for-agent` | Status `Todo` + label `Agent Ready` | Fully specified, ready for an AFK agent |
| `ready-for-human` | Status `Todo` + label `Human Only` | Requires human implementation, judgment, or manual access |
| `wontfix` | Status `Canceled` *(or `Duplicate` with `duplicateOf`)* | Will not be actioned (no label needed) |

## Linear rules

- Apply at most **one** category label (`Bug`, `Feature`, or `Improvement`) and **one** triage routing label (`Needs Triage`, `Needs Info`, `Agent Ready`, or `Human Only`) while an issue is open.
- Remove the previous triage routing label (`removeLabels`) when transitioning states, and clear routing labels (`Agent Ready`, `Needs Triage`, `Needs Info`) once work moves to `Done` or `Canceled`.
- When Linear's native `Triage` status is enabled on team `JEN`, `state: "Triage"` is sufficient for `needs-triage` (the `Needs Triage` label is optional/redundant there, and useful for `Backlog` issues awaiting triage).
- When a skill says "apply the AFK-ready triage label" (e.g. `/to-spec`, `/to-tickets`), set `state: "Todo"` and add label `Agent Ready`.
