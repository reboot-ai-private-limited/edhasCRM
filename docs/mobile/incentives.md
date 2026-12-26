# Incentives (2026-12-08)

`GET /incentives/mine` (field employees). Returns only the signed-in person's approved and paid incentives, newest period first, all years. A manager never gets their team's. Read-only; slabs, approval and payment are done in the admin panel.

Each item (money in paise, months `YYYY-MM`): `id`, `fromMonth`, `toMonth`, `targetPaise`, `achievedPaise`, `percent`, `ratePercent`, `amountPaise`, `tdsPaise`, `pfPaise`, `otherCutPaise`, `otherCutNote`, `netPaise`, `status` (`APPROVED` | `PAID`), `payVia` (`SALARY` | `SEPARATE`), `salaryMonth`, `paidOn`, `payMode`, `reference`.

`employerPfPaise` is a company cost: the phone does not show it.

Phone screen: Home → Utility → Incentives. The last list is kept for offline use. Push `data.route` = `/incentives` (see notifications.md).
