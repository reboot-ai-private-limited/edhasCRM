# Doctor-wise sales (2026-12-08)

All under `/api/sales`, signed in. Types: `packages/contracts/src/doctorSales.ts`. Not queued offline.

| Call | What |
|---|---|
| `GET /doctor-sales?userId&month` | One MR's month (MR, managers above, Admin) |
| `POST /doctor-sales {month, lines:[{doctorId, productId, qty}]}` | MR saves a draft; the lines **replace** the month |
| `PATCH /doctor-sales {userId, month, reason, lines}` | Manager corrects units while pending |
| `POST /doctor-sales/submit {month}` | MR sends; needs a proof file unless `proofRequired` is false |
| `GET /doctor-sales/team?userId&month` | Manager's team month: the live sum of approved MR reports |
| `POST /doctor-sales/team/submit {month}` | Not used any more (2026-12-08): always refused. `canSubmit` is always false |

Proof files: `POST /employee-secondary/attachments` with the extra field `scope=DOCTOR`; delete as usual.
Approvals: kind `DOCTOR_SALES`, record `userId:month` (older `userId:month:team` requests can still be decided, but change nothing); approve, reject, withdraw through `/approval`.

## Reports

- `GET /api/reports/doctor-sales?month&userId?`: sent months, a block an MR. No `userId`: your own and your team's (the office: everyone).
- `GET /api/reports/doctor-sales-sheet?month&userId?`: the same as Excel, one sheet an MR.
- `GET /api/reports/doctor-sales-history/:doctorId?month`: office only.
