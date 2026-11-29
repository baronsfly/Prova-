# NexA 17 Payroll Conformity Matrix

**Branch:** `cursor/payroll-corrective-full-fbd7`  
**HEAD (this pass):** local UX/PDF corrections (after `c92aebd`)  
**Prior:** `c92aebd` / `c2e8dae` engine·layover·PDF tip  
**SW cache:** `pilotlog-17-dev-16-payroll-ux-pdf`  
**Tests:** `node --test Main/universal-payroll.test.mjs` → **22/22 pass** (Africa/Casablanca)  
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
| SIM hours not attributed to Ground/Office | Done | Isolated training/additional quantity fallbacks; Office never uses simCount. |
| Per-layover calc + Payroll monthly sum + payslip selector | Done | `projectLayovers` per-trip totals; outside payslip excluded from payroll sum; cash separate; Settings currency. |
| PDF Payroll Check readable / matches Payroll | Done | Wider Courier table; alternating row fills; payment-contributing SIM/Ground/Layover detail only. |
| Configurator CH field clarity (SIM/Ground/Office) | Done | One Credit Hours (HH:MM) field; Coefficient / h and CH coefficient removed for those three. |
| Payslip aggregates (no SIM/Ground/Office split) | Done | `payrollDisplayLines` rolls those amount lines into Configured activities; credit/airtime/distance totals remain. |
