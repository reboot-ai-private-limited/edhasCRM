# Doctor-wise sales (2026-12-08)

All under `/api/sales`, signed in. Types: `packages/contracts/src/doctorSales.ts`. Not queued offline.

| Call | What |
|---|---|
| `GET /doctor-sales?userId&month` | One MR's month (MR, managers above, Admin) |
| `POST /doctor-sales {month, lines:[{doctorId, productId, qty}]}` | MR saves a draft; the lines **replace** the month |
| `PATCH /doctor-sales {userId, month, reason, lines}` | Manager corrects units while pending |
| `POST /doctor-sales/submit {month}` | MR sends; needs a proof file |
| `GET /doctor-sales/team?userId&month` | Manager's team month |
| `POST /doctor-sales/team/submit {month}` | Manager sends the team report |

Proof files: `POST /employee-secondary/attachments` with the extra field `scope=DOCTOR`; delete as usual.
Approvals: kind `DOCTOR_SALES`, record `userId:month` or `userId:month:team`; approve, reject, withdraw through `/approval`.
