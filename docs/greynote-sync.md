# Greynote sync marker

Edhas was last synced to greynote commit `4418feec` (2026-12-03). Next sync: diff greynote from this SHA.

Intentionally different from greynote:

- Brand assets, `apps/fieldApp/app.json` ids, `apps/web/src/features/invoices/lib/company.ts`, invoice seal removed, deploy files, `.env*`.
- **No missed-doctor carry-over** (decision-log 2026-11-23). greynote still has it: skip its `carryOver.ts` changes (including `5d9f6039` and
  `lastDoctorCallDates`); doctor rules live in `planning/application/planDoctorPolicy.ts`. greynote decision-log entries that mention carry-over
  or owed doctors apply without that part.
- **Daily report approval** is `DCR` in `APPROVAL_AUTO_APPROVE_KINDS`; `DCR_APPROVAL_REQUIRED` is retired. Point new greynote reads at that.
- Approval routing settings (full chain, auto approve) and the tabbed settings screen.
- Field app is on Expo SDK 58, notifications and Firebase off. greynote's `enableSceneSupport` is not needed on SDK 58.
- `team-hqs` route added to `rbac.matrix.txt` and `financialYear.routes.test.ts` (missing in greynote at `f0f43aaa`).
- `owed` is not a dependency of Edhas's `makePlanningSource` (no carry-over): greynote's `1bf6d81d` and `4418feec` (`planDoctors`) were applied without it, and today's plan doctors alone feed `planDoctors`.
- greynote `ea86eedc` (leave in the Tour Plan) and `da2b9c21` (per-employee limits) are applied; Edhas's own `onAutoApproved` handlers also check the limit, and the `LEAVE` kind keeps `routableAs`.

Method used: take greynote's diff for each commit, pass it through the `@greynote/` → `@edhas/`, `Greynote` → `Edhas` rename, and apply it with `git apply --reject`, then finish the rejected hunks by hand (one Edhas commit per greynote commit).
