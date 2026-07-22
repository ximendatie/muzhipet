# Animation Plans

| # | Title | Severity | Status |
|---|---|---|---|
| 001 | Replace the stepped gait with a smooth walk cycle | HIGH | DONE |
| 002 | Make desktop movement time-based and continuous | HIGH | DONE |
| 003 | Add a reduced-motion gait fallback | MEDIUM | DONE |

Recommended order: 001, then 002, then 003. Plans 001 and 002 jointly remove
the visible hitch: one fixes pose cadence, the other fixes desktop translation.
Plan 003 depends on the final asset path created by plan 001.
