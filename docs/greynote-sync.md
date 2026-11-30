# Greynote sync marker

Edhas was last synced to greynote commit `f0f43aaa` (2026-11-28). Next sync: diff greynote from this SHA.

Intentionally different from greynote:

- Brand assets, `apps/fieldApp/app.json` ids, `apps/web/src/features/invoices/lib/company.ts`, invoice seal removed, deploy files, `.env*`.
- **No missed-doctor carry-over** (decision-log 2026-11-23). greynote still has it: skip its `carryOver.ts` changes (including `5d9f6039` and
  `lastDoctorCallDates`); doctor rules live in `planning/application/planDoctorPolicy.ts`. greynote decision-log entries that mention carry-over
  or owed doctors apply without that part.
- **Daily report approval** is `DCR` in `APPROVAL_AUTO_APPROVE_KINDS`; `DCR_APPROVAL_REQUIRED` is retired. Point new greynote reads at that.
- Approval routing settings (full chain, auto approve) and the tabbed settings screen.
- Field app is on Expo SDK 58, notifications and Firebase off. greynote's `enableSceneSupport` is not needed on SDK 58.
- `team-hqs` route added to `rbac.matrix.txt` and `financialYear.routes.test.ts` (missing in greynote at `f0f43aaa`).
- **Ahead of the marker:** greynote `1bf6d81d` (Tour Plan day at one place shows its place name; From → To kept on save) is already in
  Edhas (2026-11-30). greynote's `3cd42efe` and `da2b9c21` are not yet synced. At the next sync, skip `1bf6d81d`. Edhas has no `owed` dep
  in `makePlanningSource`, so `places` was added without it.

Method used for this sync: build two temporary commits (previous and next greynote tree, passed through the
`@greynote/` → `@edhas/`, `Greynote` → `Edhas` rename) and cherry-pick the difference, which gives a three-way merge.
