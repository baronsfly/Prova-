# NexA 17 Payroll Conformity Matrix

**Branch:** `cursor/payroll-corrective-full-fbd7`  
**HEAD (this pass):** `855385a` (local only; not pushed)  
**Prior:** `3941f88` → first cleanup completion pass  
**SW cache:** `pilotlog-17-dev-14-payroll-cleanup`  
**Tests:** `node --test Main/universal-payroll.test.mjs` → **19/19 pass** (Africa/Casablanca)  
**Build:** `node scripts/build.mjs` → Web modules + IOS/Android public mirrored  

| Requirement | Status | Evidence |
| --- | --- | --- |
| Extra Credit Hours count exactly once | Done | Engine folds bonus CH into the Credit Hours Time line once; `creditDetails` records extras for PDF; zero-money credit rows are not paid separately. |
| Payroll READ ONLY 3-column grid | Done | Description \| Quantity \| Amount; line overrides removed; only Adjustments (`payArrears`) editable; Comparison/payslip remains independent. |
| Remove live legacy IBC/MAC/Morocco from NexA 17 path | Done | Live payroll/payslip use universal only; no live `macPayrollProjection`; trip layover preview uses universal layover rate (no `PAY_DEFAULTS.layoverRate`); remunerable CH ignores Morocco premium. Frozen snapshots and 16.12 history preserved. |
| Zero-money extra-credit rows on Payroll vs PDF | Done | Hidden on Payroll screen; PDF Extra Credit Hours section shows HH:MM detail; money lines omit zero-amount credit rows. |
| Time label = selected basis | Done | `timeBasisLabel(...)` on Time line. |
| Durations HH:MM | Done | `formatPayrollQuantity` / `fmtHours` on screen and PDF. |
| Preserve 16.12 + frozen history | Done | No edits under 16.12-stable; frozen months render stored projection unchanged. |
