# NexA 17 Payroll Conformity Matrix

| Requirement | Status | Evidence |
| --- | --- | --- |
| Extra Credit Hours count exactly once | Done | `Main/modules/universal-payroll.mjs` folds bonus credit into the Time line once and `Main/universal-payroll.test.mjs` verifies `creditDetails` is not duplicated for night credit. |
| Payroll READ ONLY 3-column grid, no direct overrides | Done | `Web/pilotlog-16.12.js` renders Payroll as a 3-column read-only grid and removes live line override handling. |
| Remove live legacy IBC/MAC/Morocco logic from NexA 17 path while preserving 16.12 and frozen history | Done | `Web/pilotlog-16.12.js` no longer feeds line overrides into the NexA 17 universal payroll path; frozen snapshots still render unchanged. |
| Zero-money extra-credit rows hidden on Payroll but preserved in PDF detail | Done | `Web/pilotlog-16.12.js` hides zero-amount `credit` rows in Payroll, while `Main/modules/universal-payroll.mjs` still emits them for payroll PDF detail. |
| Generic `Time` label replaced with actual selected basis | Done | `Main/modules/universal-payroll.mjs` uses `timeBasisLabel(...)`; covered by test in `Main/universal-payroll.test.mjs`. |
| All durations HH:MM | Done | `Web/pilotlog-16.12.js` formats payroll quantities with `formatPayrollQuantity(...)`; `Main/modules/universal-payroll.mjs` formats PDF payroll quantities with `fmtHours(...)`. |
