# Personal agent competitive optimization

## Decision

PiPiBot already has the broad capability surface needed for a personal agent team. The next improvement should make the existing work legible and actionable from one place. The Mission Board now exposes a single next action that prioritizes human decisions, code review, unclaimed work, active runs, and task creation.

## Benchmark signals

| Product | Observable strength | PiPiBot response |
| --- | --- | --- |
| [ORCA](https://github.com/Nethyric/orca) | Parallel desktop agents, many tools, MCP, private-by-design execution | Keep the existing multi-host lanes, worktrees, and MCP surface. Make the next action visible before users inspect individual lanes. |
| [T3 Code](https://t3code.org/what-is-t3-code) | One control plane for installed agent harnesses, isolated branches, diffs, and remote access | Keep Mission Board, activity, and diff review in one workflow. Route users directly to the highest-value pending action. |
| [Grok Bot](https://www.youtube.com/watch?v=F1_0Lkp16Rc) | Long-running work across apps, memory, and approval handoffs | Keep persistent conversations, routines, and Needs You. Surface blocked human decisions as the first action. |
| [Muse](https://apnews.com/article/3a4572eb4cf4e95a8d0dfdad6e6ca065) | Goal-oriented plans, autonomous continuation, and a dedicated execution environment | Keep goal-first routines and remote hosts. Make background progress visible without requiring a new dashboard. |

## Implemented slice

- Added a Mission Board focus strip that derives its state from existing board threads, approvals, worktree reviews, active runs, and group lanes.
- Added direct actions for opening a decision, opening a code review, claiming the next unblocked task, viewing activity, or creating a task.
- Preserved the existing board and data model. No new persistence, transport, or scheduling path is introduced.
- Kept the action order deterministic so the same workspace state always produces the same recommended next step.

## Follow-up sequence

1. Add a compact cross-device focus card to the iOS companion that mirrors the Mission Board focus action.
2. Add run comparison for parallel coding sessions, using existing worktree and run evidence.
3. Add goal-level progress summaries for long-running routines and group tasks.

## Acceptance checks

- The focus strip always presents one actionable next step or task creation.
- Selecting the action opens the existing destination or invokes the existing board operation.
- Existing board counts, approvals, and worktree review behavior remain unchanged.
- macOS product build completes and the design audit remains clean.
