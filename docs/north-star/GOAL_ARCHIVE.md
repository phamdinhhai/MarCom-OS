# Goal archive — append-only acceptance record

Archive opened during the first North Star reconciliation. Prior P0-004 tasks are not automatically North Star goals. Only append an accepted goal once all required tests at required levels pass. If later regression, append a regression event and return the goal to REGRESSED in the register. Preserve earlier records.

| Date | Goal ID | Scope version | Commit | Test IDs & level | Evidence path | Owner approval (if needed) | Result |
|---|---|---|---|---|---|---|---|
| 2026-12-03 | G01 | INS baseline v1 | `cae6ed4` | T09 `LOCAL_E2E`, T17 `STATIC` and root regression suite | [P0-006](../evidence/P0-006.md), [P0-005](../evidence/P0-005.md) | N/A for baseline preservation | PASS |
| 2026-12-03 | G14 | INS read-only audit v1 | `cae6ed4` | T12 `LOCAL_E2E`: pinned Claude Ads healthy Meta snapshot replay, missing snapshot and unsupported platform | [P0-005](../evidence/P0-005.md), [P0-006](../evidence/P0-006.md) | N/A, offline diagnostics only | PASS |

## 2026-12-03 release snapshot

- INS: `NOT_ACHIEVED`. G01 and G14 are archived PASS (2 of 16). G02 is REVIEW. G05/G06 and other live/UAT goals remain blocked or partial.
- ENS: `NOT_ACHIEVED`.
- Gate: `NO-GO`. The selected fork has local audit and navigation evidence. Full-suite findings, private deployment, authorized provider assets and owner UAT remain open.

## Archive entry template
- Goal ID + outcome / exact scope:
- Commit + upstream pins:
- Test IDs, actual commands, result, level and origin:
- Evidence / screenshots (sanitized) / discrepancy resolution:
- Owner sign-off ref (or N/A with reason):
- Residual limitations / deferred scope:
- PASS / REGRESSED / DEFERRED_OWNER (deferred is not PASS):

## Release snapshots
- INS: NOT_ACHIEVED (baseline report; live gates open).
- ENS: NOT_ACHIEVED.
- Add dated snapshot with required goals passed / total, blockers and signed release gate. Do not mark release achieved merely because all runnable tasks are done.
