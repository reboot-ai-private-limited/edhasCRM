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
Approvals: kind `DOCTOR_SALES`, record `userId:month` (older `userId:month:team` requests can still be decided, but change nothing); approve and reject through `/approval`.

## Locked once sent (2026-12-08)

- The MR cannot withdraw: `canWithdraw` is false and withdrawing answers 409. A manager rejects a waiting month; Admin reopens an approved one.
- A reopened month can be saved and sent again even after the deadline.

## MRF and short names

- `PATCH /api/field-master-data/doctors/:id/mrf {mrfLakhs: number|null}`: the MR holding the doctor, or Admin. Any time, no approval. Information only.
- The `fieldMasterData` pull has `doctors[].mrfLakhs` and `products[].shortName` (both may be absent from older servers).

## Reports

- `GET /api/reports/doctor-sales?month&userId?`: sent months, a block an MR. No `userId`: your own and your team's (the office: everyone).
- `GET /api/reports/doctor-sales-sheet?month&userId?`: the same as Excel, one sheet an MR, in the company's chart layout: every doctor they hold, area and road, MRF, each month of the year (report month highlighted), that month's units by product.
- `GET /api/reports/doctor-sales-history/:doctorId?month`: office only.
