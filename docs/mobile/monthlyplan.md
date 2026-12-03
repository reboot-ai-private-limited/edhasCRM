# Mobile — Monthly Plan and Work With

> **2026-11-17 — no Work With in the Tour Plan.** A Tour Plan day is a working type, **routes** and remarks. Who the day is worked with is chosen on the **Daily Plan** after the route ([`dailyplan.md`](dailyplan.md) §1b). `workWith` is still accepted in the body but **dropped** (not stored, not copied into the Daily Plan); plans saved earlier keep their old values as history. **A manager's routes** are the routes held by **anyone below them**, plus their own (`400` on `routeIds` otherwise): use `GET /planning/team-routes` (HQ first, then type-ahead search, paged; each route lists who holds it and its doctor count) — never load every route. An MR's routes are still only their own.

What the field app must do for the Monthly Plan, and the rules the server enforces (the Daily Plan is in [`dailyplan.md`](dailyplan.md)). The server is the authority: the phone's cached status is a UX gate only and may be stale. Design background: [`LLD/planning.md`](../LLD/planning.md), [`decision-log.md`](../decision-log.md).

**Changed 2026-11-02:** late-submission exceptions: `lateSubmitAllowedUntil` reads `null` and a grant is refused (`409 GRANT_PERIOD_LOCKED`) once the month's payroll or expenses are settled. No phone change needed. See [`../LLD/lateGrants.md`](../LLD/lateGrants.md).

**Admin and HR edit an approved plan, 2026-10-25 (server and web built; the phone has not):** Admin and HR can change an employee's `MANAGER_APPROVED` or `APPROVED` month for days **after today** only (rule 20), and Admin can delete a month that has not started (rule 21). The reason on any amend is now **optional** (rule 19).

**Manager edits a waiting plan, 2026-10-23 (server built; the phone has not built any of it):** a manager above the employee, or Admin, can now change the employee's Monthly Plan while it is `SUBMITTED` (rule 19, `PATCH /planning/monthly/:id/amend`, section 5). The employee is sent a push and sees the change in `amendments`. What the phone must build is in section 6.
**Status key:** ✅ built on the server and web. The phone app is another team's; this is the contract it builds against.
**Field app, checked 2026-10-13 (typechecked and linted, not yet run on a phone):** built - the Tour Plan with day entries, out-station trips (`returnDate`, stay and transit days), deadline and resubmit and late windows, rejection reason, and Work With from `/identity/work-with`.

## 1. The rules

| # | Rule | Status |
|---|---|---|
| 1 | One Monthly Plan per employee per month: up to 31 day entries, each with a working type (`FIELD_WORK`, `DOCTOR_CAMPAIGN`, `MEETING`, `CONFERENCE`, `STRIKE`), routes, work-with people and remarks. Field work and doctor campaign need routes; the others have none. | ✅ |
| 2 | **Deadline** for month *M* = the end of the business day of `MONTHLY_PLAN_SUBMIT_CUTOFF_DATE` (default the 28th) **of the month before**. | ✅ |
| 3 | The business day follows the **global day start** (`DAY_START_TIME`, e.g. `02:00`) in `BUSINESS_TIMEZONE`. With `02:00`, the 28th ends at **01:59:59.999 on the 29th**, not at midnight. Never compute this on the phone — show `submitDeadline` from the server. | ✅ |
| 4 | Save is free while the plan is a draft, and works **offline**. **Submit needs a live connection** (it is never queued). | ✅ |
| 5 | The month goes to the manager as **one unit** (no per-day status). **One approval is enough (2026-10-23):** the manager approves, or Admin does in their place, whoever acts first, and the plan is `APPROVED`. There is no second Admin step. | ✅ |
| 6 | A submitted or approved plan is **frozen for the employee**. Editable again only after a rejection, a withdrawal, or an Admin reopen. (Admin and HR can still change an approved month's later days: rule 20.) | ✅ |
| 7 | After the deadline, submit is refused with `409 PLAN_SUBMIT_LATE` unless one of: (a) the after-rejection resubmit window is open, (b) Admin granted a late-submission exception. | ✅ |
| 8 | **Resubmit window** after a rejection: `MONTHLY_PLAN_RESUBMIT_GRACE_HOURS` (default 24 h), at most `PLAN_RESUBMIT_GRACE_MAX` times (default 2), and **never after the month has started**. | ✅ |
| 9 | **Late-submission exception**: Admin can allow one employee to submit one plan after its deadline, once. A manager can too, for their team, only while `LATE_PLAN_GRANT_BY_MANAGER` is on. Used up by the submit. It reads `null` (and the server refuses a grant, `409 GRANT_PERIOD_LOCKED`) once that month's payroll is finalized, or the employee's expenses for the month are finalized or partly paid: a plan changing after the money is settled would leave salary and TA/DA wrong. Finalizing ends any exception still open. See [`../LLD/lateGrants.md`](../LLD/lateGrants.md). | ✅ |
| 10 | **Length (2026-11-19):** an exception lasts **30 minutes, 1 hour (default) or 12 hours** from the moment it is granted, chosen on the phone and the web (`duration`: `30m` / `1h` / `12h`; a longer or free end time is refused, and an older client's `expiresAt` is ignored). A daily plan's is cut at the end of its day. Without a choice it lasts 1 hour. Admin grants it on the web (**Late submissions**). | ✅ |
| 11 | When the month is approved, each entry from **today onward** becomes that day's Daily Plan (`source: MONTHLY`, a draft). The employee can **change its working type, work with and doctors** (not the routes or remarks) while it is editable, and still **submits it each day** and the manager still approves it - see [`dailyplan.md`](dailyplan.md) section 1a (2026-10-14). The server keeps what this plan said (`plannedFrom`) and the day shows "changed from monthly". A manager also chooses Work With from their whole team (section 1b). A changed day becomes `MANUAL` and is not overwritten if the month is approved again. | ✅ |
| 12 | **No approved Monthly Plan = no work that month.** Daily plans for the month can't be saved or submitted, and nothing can be logged. Refused with `MONTHLY_PLAN_NOT_APPROVED` (REST `409` on saving or submitting a daily plan, `publicDetails.planMonth`; a sync record or DCR submit is refused with the same code). The month of a day is its business date's month. A new joiner or anyone who missed the deadline asks Admin for a late-submission exception. Applies to every month, including the current one. | ✅ |
| 13 | A blocked employee (missed reports) cannot submit; the server says so. | ✅ |
| 14 | Every route must be one of the employee's own active routes; every work-with person must be an active employee; nobody lists themselves or a person twice. | ✅ |
| 15 | **The routes chosen here decide the day's doctors.** The Daily Plan inherits each day's routes; the employee can then pick doctors only if they are **assigned to them and on that day's routes** (a manager's daily plan may also use the routes and doctors of the team members they work with; the Monthly Plan itself still takes only their own routes) (otherwise `400` on `doctorIds`). So choose the routes carefully: a doctor on a route not planned for the day can't be added. See [`dailyplan.md`](dailyplan.md) rule 2a. | ✅ |
| 16 | **Out-station trip.** On the day the employee leaves, an entry may carry `returnDate` (after `planDate`, this month or the next, field work or doctor campaign, with at least one out-station route). The server writes the days in between as `dayKind: STAY` and the return day as `dayKind: TRANSIT`, copying the trip's routes, work-with and remarks. Leave `returnDate` empty for a same-day return: that is an ordinary day. Send the entries back as they were read (stay/transit days included) or without them; the server rebuilds them from the trip. A trip can't run over another planned day and can't return later than the month after. **A trip that crosses a month end** also writes its stay/transit days into the next month's plan (made as a draft if it has none); that month still needs its own submit and approval by its own deadline. Saving is refused (`400`) if one of those days is already planned there, and (`409`) if the next month's plan is waiting or approved. Cutting the trip short removes the days again. A `returnDate` on a trip with no out-station route is refused at submit (`400` on that day's `routeIds`). | ✅ |
| 17 | **What the days earn** (once each day's report is approved): trip day = TA + out-station DA; stay day = out-station DA, no TA; transit day = TA + **ex-station** DA. Each stay and transit day is a normal working day: it needs its own approved Daily Plan (inherited) and a submitted DCR, and calls may be made on it. The phone shows them as locked trip days; to change a trip, edit the first day. | ✅ |
| 18 | **Weekly off and holidays are locked (2026-10-22).** The employee's **weekly off days** (e.g. every Sunday and the 1st and 3rd Saturday, from the `WEEKLY_OFF_SCHEDULE` setting) and every **holiday that applies to their main HQ** (National, their main HQ's, or its Zone's; for a manager, *not* the other HQs and Zones they cover) are shown already filled in as **"Weekly off"** or **"Holiday · Durga Puja"** and **can't be planned or changed**. The server lists them in `offDays` (section 3) and refuses an entry on one with `400` on `entries.N.planDate`, and a trip that runs over one (stay or return day) with `400` on `entries.N.returnDate`; the message names the day, e.g. "Fri, 2 Oct is a holiday (Gandhi Jayanti), so it can't be planned." The screen should not offer those days at all: show them greyed with the label, and keep a trip's date pickers off them. **Submit checks again**: if HR adds a holiday after the plan was saved, the submit is refused the same way; the employee takes the day out and submits. In an approved month, a holiday added later gets no Daily Plan (one already written stays). | ✅ server; 📱 phone to show |
| 19 | **A manager can edit a plan that is waiting for them (2026-10-23).** Anyone above the employee in the chain, and Admin, can change **any day** of a `SUBMITTED` plan: working type, routes, work with, remarks, trips. Never the employee, never on their own plan. The reason is optional (≤ 500; blank is fine). The whole month is sent (as for a save) and checked like the employee's own: off days (rule 18), trips (rule 16, also into next month), the employee's own active routes and work-with people (rule 14). The plan **stays `SUBMITTED`**: the manager then approves or rejects it as usual. The days it replaced are kept in `amendments` (oldest first). Not allowed on a draft or rejected plan (the employee edits those: `409`) or one the manager has already approved (`MANAGER_APPROVED`, `APPROVED`): `409` "Ask Admin to reopen it" for a manager — Admin and HR use rule 20 instead, or Admin reopens, the employee changes it, and it goes through approval again. Days are copied into Daily Plans only once the manager has approved, so an edit made while waiting never has to be chased into them. | ✅ server; 📱 phone to build |
| 20 | **Admin and HR can edit an approved month (2026-10-25).** On a `MANAGER_APPROVED` or `APPROVED` plan, through the same `PATCH /planning/monthly/:id/amend`, but only **days after today** may change (the business date, `409` `PLAN_DAY_LOCKED` naming the day). The approval stays as it is; the old days go to `amendments`, the employee gets the push. A trip that has begun keeps its start and every stay/transit day up to today; only its `returnDate` can move, to tomorrow or later (so a trip cannot be made to end today, and a day that is today or past cannot gain a trip). The Daily Plans written from the month follow: a day nobody touched (inherited, not amended, not waiting or approved) is updated, created or removed; if the employee changed, sent or had a day amended the whole edit is refused (`409` `PLAN_DAY_IN_USE`, naming the days) and nothing is saved. A trip spilling into a next-month plan that is waiting or approved is refused. A manager still gets `409` on an approved plan. | ✅ server and web; 📱 phone to build |
| 21 | **Admin can delete a month that has not started (2026-10-25).** `DELETE /planning/monthly/:id`, Admin only (HR `403`): removes the plan, its approval request and history, and its Daily Plans for good, in one transaction. `409` if the month has started, a Daily Plan of it was already sent (waiting or approved: `PLAN_DAY_IN_USE`), or a trip in it runs into next month (shorten it first). The employee can then plan the month again. | ✅ server and web |
| 23 | **Locked days (2026-11-18).** Once a month has been approved, a day is **locked** when it is **before today**, or its **Daily Plan is approved** (a later day: waiting or approved). **Today** stays open while its own Daily Plan is not approved, so a running trip that began today can change route; once today's Daily Plan is approved, only the trip's return date can move (refused with a message saying so). Nobody changes a locked day: not the employee after a reopen, rejection, withdrawal or late exception, not a manager editing the waiting plan (rule 19), not Admin or HR (rule 20). Refused with `409 PLAN_DAY_LOCKED`, `publicDetails.planDate` naming the day. Adding a day to the past, or dropping a worked one, is refused the same way. A **trip** follows from it: a begun trip keeps its start and every locked day, only its `returnDate` moves, to after the last locked day. A late exception only moves the deadline; it never unlocks a day. A plan that was never approved can still plan today and later, but **a day that is over is locked all the same** (2026-11-19); a day whose Daily Plan was sent is locked too. **The phone shows a lock** (not the edit pencil) on every day before today and on today once its Daily Plan is approved, whether or not the day has an entry; today otherwise shows the pencil. **Exception:** the day a still-running trip began on opens on the phone so its return date can move later; a trip that began before today cannot change route at all, because its first day is over. The view and the sync snapshot list the locked days as `lockedDays` (`YYYY-MM-DD[]`): show them locked. | ✅ server, phone |
| 24 | **Approving late cannot rewrite days that passed in between (2026-11-18).** When a month is approved, any locked day that was typed differently is **put back**: to the day's Daily Plan (working type, routes, remarks) if it has one, else to the day as last approved (`approvedEntries`, set at every approval). A day added to the past after that approval is dropped; a worked day that was deleted comes back. Recorded in `amendments` with the reason "Kept as already worked: …". The first approval of a month has nothing to compare with. | ✅ |
| 25 | **The Tour Plan mirrors the approved Daily Plan (2026-11-18).** When a day's Daily Plan is approved, or changed after approval by Admin/HR, its working type, routes and remarks are written into that day's Tour Plan entry (`amendments`, reason "Changed on the Daily Plan for …"). Days of a trip are not mirrored: they keep the trip's type and routes (a Daily Plan on a trip day can't change them). | ✅ |
| 22 | **Tour Plan download is one Excel file, built by the server (2026-11-19).** `GET /api/reports/tour-plan?userId=&month=` returns an `.xlsx` (`EDHAS TOUR PLAN <YYYY-MM> <name>.xlsx`): a title, then a row for **every calendar day** with Date (a real date, `dd mmm yyyy`, in a column wide enough that Excel never shows `####`), Day, Work type, Trip, Routes (with the route type), From, To, Work with and Remarks; weekly offs, holidays and unplanned days are rows too. **Only an approved plan** is handed out (`409` otherwise); the employee, their manager, Admin, HR and the Accountant may read it. The phone (own Tour Plan screen, Reports → TP Report, and Team → person → Download) and the web (Employees → Download monthly plan, and the approval page's Download Excel) all call it, so they give the same file; the old CSVs are gone. The older CSV file-name rule it replaces (2026-10-26): `<name>-<designation>-tour-plan-<YYYY-MM>-<code>.csv`, all lower case: `rahul-roy-mr-tour-plan-2026-11-emp03.csv`. *Name* is the **employee's whole name** (a manager downloading a team member's plan uses the member's name, never their own); the name keeps only `a-z` and `0-9`, joined by single hyphens, with accents folded to the plain letter (`Zoë D'Souza` becomes `zoe-d-souza`) and anything else (an apostrophe, Devanagari) dropped. *Designation* is `MR`, `ASM`, `RSM`, `ZSM` or `NSM` (left out if the employee has none). The employee code goes last so two people with one name and designation never overwrite each other in a shared folder. If the name has no Latin letters the file starts with the code instead (`emp03-tour-plan-2026-11.csv`). The same rule is used for Expenses ([`expenses.md`](expenses.md) rule 11) and by the web portal. **Columns (field app, 2026-11-02):** the phone's Tour Plan CSV is `Date, Day, Work type, Trip, Routes, From, To, Work with, Remarks`; From and To are read off each route's name ("slg-1 to bagdogra" gives From `slg-1`, To `bagdogra`), one per route joined with "; ", with "-" for a route that has no From when another has one. | ✅ server, phone, web |

## 2. Statuses

`DRAFT` → `SUBMITTED` → `MANAGER_APPROVED` → `APPROVED`. Also `REJECTED`, `WITHDRAWN`, `REOPENED` (the last three are editable and can be resubmitted). Treat `MANAGER_APPROVED` and `APPROVED` both as "approved" for the user's purposes; the server's gate counts both. **Single approval (2026-10-23):** new and resubmitted requests no longer pass through `MANAGER_APPROVED`: the manager's approval, or Admin's, ends at `APPROVED`. Old rows were moved to `APPROVED`, but keep treating `MANAGER_APPROVED` as approved. So the phone's wording "Approved by your manager", "Waiting for Admin" and "With Admin" no longer applies to these plans: show a plain **Approved**, and for `SUBMITTED` **Waiting for approval** (the manager or Admin).

## 3. What the phone should show

From `GET /planning/monthly?from=YYYY-MM&to=YYYY-MM` (each row):

| Field | Use |
|---|---|
| `status` | badge; whether Edit / Submit / Withdraw are offered |
| `submitDeadline` | "Submit by …" in the business timezone (rule 3) |
| `resubmitAllowedUntil` | non-null: "You can still resubmit until …" |
| `lateSubmitAllowedUntil` | non-null: "Admin allowed a late submission until …". `null` also when the month is settled (payroll finalized, expenses finalized or paid): show the normal deadline text. |
| `approval` | who/when it was submitted and decided |
| `amendments` | a manager's or Admin's changes while the plan waited, oldest first: `[{ by, at, reason, previous }]`, `by` the user id, `previous` the entries it replaced. Show **"Edited by your manager"** with the reason, and on request what the day was before (look `previous[].routeIds` up in the plan's `routes`, section 4). |
| `offDays` | the month's locked days for this employee, as they stand now: `[{ date, reason, name }]`, `reason` `WEEKLY_OFF` or `HOLIDAY` (a holiday on the weekly off reads as the holiday), `name` the holiday's name (several joined with " / "), `null` for a weekly off. Show each as a locked row (rule 18). |

- Past `submitDeadline` with neither window set: show **"The deadline has passed. Ask Admin for a late-submission exception."** and disable Submit. (Still call the server — the phone's clock may be wrong.)
- On `PLAN_SUBMIT_LATE` show the same message with `publicDetails.deadline`.
- A rejected plan shows the rejection reason (from the approval request) and a Resubmit button while `resubmitAllowedUntil` is set.
- **Locked days offline, and for a month with no plan yet:** the sync snapshot's `planning.planOffDays` lists this month's and next month's locked days (same shape as `offDays`). Use it, **not** the HR holiday list: that one follows every HQ the employee covers, which for a manager is wider than what locks the plan.
- With no approved plan for the month, the Daily Plan and call screens show **"Your monthly plan for <month> isn't approved yet."** and a link to the Monthly Plan screen.

## 4. Endpoints

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/planning/monthly` | Save the whole month (draft). Body `{ planMonth: "YYYY-MM", entries: [{ planDate, workingType, routeIds, workWith, remarks, returnDate? }] }` (entries read back also carry `dayKind`: `NORMAL`, `STAY`, `TRANSIT`)`, ≤ 31 entries, each date inside the month, no date twice. |
| `GET` | `/planning/monthly?from&to` | Own plans, ≤ 12 months, with the state fields above. |
| `GET` | `/planning/monthly/:id` | One plan, also `amendments`. Also `routes[{id,name,routeType}]` (2026-10-22; from 2026-10-23 also the routes of the days an amendment replaced): every route the entries and `previous` days name, once each; look an entry's `routeIds` up in it. |
| `POST` | `/planning/monthly/:id/submit` | Submit; online only. |
| `GET` | `/planning/monthly/:id/routes` | The routes the plan's owner covers (active), named and typed, for the manager's route picker (2026-10-23). Owner, anyone above them, Admin. |
| `PATCH` | `/planning/monthly/:id/amend` | Manager above the employee, or Admin; online only. Body `{ entries: [...as a save, the whole month], reason? }`, `reason` optional (≤ 500). HR and Admin also on an approved plan, days after today only (rule 20). Returns the plan as `GET /:id` does. See rule 19. |
| `DELETE` | `/planning/monthly/:id` | Admin only; a month that has not started (rule 21). |
| `GET` | `/identity/work-with` | Work-with candidates (below). |
| `GET` | `/planning/late-grants` | Own late-submission exceptions (`status`, `expiresAt`) — the same time the plan row's `lateSubmitAllowedUntil` shows. |

Errors the screen must handle: an entry or trip on a locked day (400 on `entries.N.planDate` / `entries.N.returnDate`, rule 18), `PLAN_SUBMIT_LATE` (409), `GRANT_PERIOD_LOCKED` (409, on a manager's `POST /planning/late-grants`: show the server's message), `MONTHLY_PLAN_NOT_APPROVED` (409), "already waiting / already approved" (409), "plan changed while it was being submitted — reload" (409), blocked (403), validation errors with `field` (e.g. `entries.3.routeIds`).

On amend: `403` the employee amending their own plan; `404` the plan isn't one of your team's; `409` the plan is a draft or was rejected ("the employee can edit it"), is approved and the caller is a manager ("Ask Admin to reopen it"; Admin and HR: rule 20), changed while you were editing ("Reload it and try again"), or a trip runs into a next-month plan that is waiting or approved; `400` a day is invalid (a route that isn't the employee's, a locked day, an overlapping trip), with `field`.

## 6. What the phone needs to build for the manager edit (2026-10-23)

| # | Item | Status |
|---|---|---|
| M1 | On the approval screen of a `MONTHLY_PLAN` request in `SUBMITTED` (the manager's own turn), offer **"Edit plan"** to a manager above the employee. Not for `MANAGER_APPROVED`/`APPROVED`, and not to the employee. Online only. | phone |
| M2 | The edit screen shows the employee's month (`GET /planning/monthly/:id`) with every day editable, including trips and locked off days as in rule 18. Save sends the **whole month** and an **optional reason** to `PATCH /planning/monthly/:id/amend`. After it, show the plan again and let the manager approve or reject as before. | phone |
| M3 | **Routes.** To let the manager pick routes, call `GET /planning/monthly/:id/routes` (online): the employee's active routes, `[{ id, name, routeType }]` by name, readable by the plan's owner, anyone above them and Admin. Offer exactly these; the server refuses any other route (`400` on `entries.N.routeIds`). | phone |
| M4 | Show `amendments` on the plan for the employee and for later approvers: who (`by`), when (`at`), the reason, and the previous days. | phone |
| M5 | Handle the amend errors above. On "plan changed while you were editing", reload and let the manager redo it. | phone |
| M6 | The employee receives a push (`PLAN_AMENDED_MONTHLY_PLAN`, opens `/plan/monthly`) — see [`notifications.md`](notifications.md). The plan they see after it is the edited one; no action is needed from them. | phone |

## 7. A ZSM with a Zone and no HQ sees every route in it (fixed 2026-10-23)

**Symptom.** A ZSM is added with a Zone (or two) and no HQ ticked, which should mean *every HQ in that Zone*. In the Monthly Plan the route picker is empty for them. **This is a server gap, not a phone bug**: the phone shows what `GET /territory/my-routes` returns, and that list is empty.

**Cause.**
- Onboarding stores the ZSM's Zones/HQs only as a *coverage* (`ManagerCoverage`: `hqIds`, `zoneIds`). Coverage is for who can be picked as a manager and for which holidays apply; it assigns no route.
- The route picker (`/territory/my-routes`, and the plan's own-route check in rule 14) reads **route assignments** only (`ListRoutesForUserUseCase`). The wizard assigns routes only from the `routeIds` it is given, and requires them only for an MR, so a ZSM, and an ASM or RSM, get none.
- Result: coverage says "all HQs of the Zone" but no route is assigned, so the picker has nothing, and a plan with any route is refused (`400` on `entries.N.routeIds`).

**Fixed on the server (2026-10-23), for every designation.** The routes a person covers: in each HQ they cover, the routes assigned to them there; **if none is assigned in that HQ, every active route of it**. A covered Zone with none of its HQs named counts as all its HQs. So a ZSM with a Zone and no HQ gets all routes of the Zone, and an MR, ASM or RSM with an HQ and no route chosen gets all routes of the HQ. This one list feeds `/territory/my-routes`, `GET /planning/monthly/:id/routes`, the plan's own-route check (rule 14) and doctor/chemist access.

**What the phone does.** Nothing to change: the same calls now return the routes. Do not work routes out from the Zone/HQ on the phone. After a refresh, a ZSM's route picker is filled.

## 5. Work With ✅

A day (planned or on a call) can name colleagues to work with.

`GET /identity/work-with` — FIELD only.

No query. It returns **only the caller's own reporting tree (changed 2026-11-02)**: every manager above them (their manager, that manager's manager, up to the top) **and** everyone below them at any depth. Active people only. Nobody from another branch, no org-wide list. An MR gets their upline; a manager gets their upline plus their whole team.

**Breaking change for the phone.** `scope=managers` / `scope=all` no longer exist; the server ignores the parameter, so an old build keeps working but sees the tree list either way. Remove the **Managers / All employees** switch and the org-wide search; search only inside this list.

Each row: `{ id, employeeCode, name, designation, label }`. `label` is ready to print: **`Asha Rao (ASM)`**; with no designation it is just the name. The caller is never in the list. Sorted by name.

**Demo accounts:** `isDemo` accounts (the seeded DEMO team) are left out for real employees, and are listed only to another demo account.

**Saving enforces the same list (2026-11-02).** A plan (daily or monthly) that names someone outside the caller's upline and downline, or someone inactive, is refused with `400` on `workWith` (`userIds` lists them). This now applies to every employee, not only managers.

Suggested phone behaviour:
- Cache the list on the phone and refresh it with every background sync, so the picker works offline. Re-fetch after a manager change, because the tree moves.
- One picker over this list, with a search box (name or code).
- Print `label` on chips and summaries.
- Send only the ids as `workWith: string[]` (≤ 20 a day).

**Colleagues named on plan reads (2026-10-26).** Every plan day keeps `workWith: string[]` (ids), and the reads below now also carry **`workWithPeople: [{ id, name, designation, label }]`** for the same people, in the same order, with `label` ready to print (`Asha Rao (ASM)`; just the name with no designation). It is read-only; **saving still sends `workWith` ids only**. Where it appears:

| Read | Where |
|---|---|
| `GET /planning/daily/:id` | on the plan itself |
| `GET /planning/monthly/:id` and the by-user read | on every `entries[]` item, and on each `amendments[].previous[]` item |
| `GET /team/plans` | `dailyPlan.workWithPeople[]` |
| `GET /sync/...` planning snapshot | on every `dailyPlans[]` item and every `monthlyPlans[].entries[]` item |

The list/history reads (`GET /planning/daily`, `GET /planning/monthly`) do not carry it; use the cached `/identity/work-with` list or open the plan.

**Phone change needed (not done by this team).** The request-summary screen (`approval-summary.tsx`, "Works with") builds `"N colleague(s)"` from `day.workWith.length`. The server cannot change that text. To show names, print `day.workWithPeople.map(p => p.label).join(', ')` (and keep `Nobody` when it is empty). The designation is the person's **current** one.

The web plan and call previews show each person with their designation, like `Ravi (MR), Asha (ASM)`. The designation is the person's **current** one; a later promotion changes how an old day reads. (Keeping it as it was on the day would need a snapshot on every plan day and call — not done.)


## 8. A manager reopens an approved Tour Plan (2026-11-19)

- Team -> the person -> Plans -> **Reopen Tour Plan** (this month and later, an approved plan of someone below you), with a reason. Admin can reopen too (HR cannot). Reopening asks **how long they have to send it again: 30 minutes, 1 hour (default) or 12 hours**, sent as `duration` in `POST /approvals/:id/reopen` (optional, so an older phone gets 1 hour). The plan goes **back to the employee** (status `REOPENED`), who is told.
- The employee changes the days **after today** and **sends it again, even in the running month, until the reopen's deadline** (the reopen makes a late-submission exception for that time, shown as `lateSubmitAllowedUntil`; after it runs out the plan needs a new exception like any late plan). Days that are over, or whose Daily Plan is sent or approved, can't change (rule 23). Their manager, or Admin, approves it again; the untouched Daily Plans follow it (rule 24).
- **The employee keeps working meanwhile**: a month that was approved before stays open for calls and Daily Plans while it is reopened or waiting again. A rejection or withdrawal closes it as for any plan.
- A manager does not edit an approved plan directly any more (the change-request idea of the same day is dropped); a plan waiting for a manager's decision can still be edited by them (rule 19), and Admin/HR can still change an approved month's later days (rule 20).

## 9. Trips over weekly offs and holidays (2026-11-19)

- A trip (rule 16) may **run over weekly offs and holidays** and may **come back on one**. The server writes no stay or return day on them: they stay "Weekly off" / "Holiday", with no Daily Plan, report or DA, and a return on one earns no TA (rules 17 and 18 apply only to the days that are written). The day a trip **leaves** still cannot be an off day. The trip may come back this month or next, so 27th to the 8th of next month works; next month's days are written into that month's plan as before.
- On the phone the return date is picked on the **month calendar** (this month or next), and **Leaves on** moves the trip's first day to another free day of the month: the stay and return days move with it. A manager or Admin editing an approved month uses the same form for days after today (rule 23 still locks past and sent days).

## 10. A day is one From → To (2026-11-26)

Replaces the route ticks on a Field Work or Doctor Campaign day. Decision-log 2026-11-26 (phases 4–6).

- **From** and **To** are places (towns or stations under an HQ). An MR picks from the places of their own HQ, offline: `territory.places` in the sync pull, with each route's `fromPlaceId` / `toPlaceId`. A manager (their team's HQs too), or anyone editing someone else's month, asks the server: `GET /planning/places?userId=` and `GET /planning/destinations?fromPlaceId=&userId=`.
- **To** lists only places a typed route reaches from From (with its km), plus **Stay at From** (a day at one place, no route). No route, not offered: "Ask Admin to add one".
- Send `fromPlaceId` and `toPlaceId` with `routeIds: []`; the server finds the route between them and returns it in `routeIds`. A day with no route between the places is refused (`400`, `entries.N.toPlaceId`). A place outside the plannable HQs is refused (`entries.N.fromPlaceId` / `toPlaceId`).
- **Showing a saved day (2026-11-30).** Keep `fromPlaceId` / `toPlaceId` when reading entries back, and send them again on save: a day at one place has no route, so they are all it has. Title the day "Siliguri → Naxalbari", or just "Siliguri" when From = To. Each entry (sync pull, `GET /planning/monthly/:id`, `GET /planning/users/:id/monthly/:month`) and a Daily Plan (sync pull, `GET /planning/daily/:id`) also carries read-only `fromPlaceName` / `toPlaceName`, for places the phone has not cached (another HQ, someone else's plan). Older servers leave them out.
- **No trips** on such a day (no `returnDate`): the days themselves say where you are. Older days keep their routes and trips until changed.
- A new day's **From** starts where the last planned day ended (at the HQ town after a day trip, or at the start of the month).
- **Older phones** still sending `routeIds` keep working: a single route becomes its two places on the server.
- What a day pays is in `hld/06` §2b: a day trip (home the same night) pays the km there and back; going away, moving on and the return pay it one way; DA is measured against your own HQ.

## 11. Leave on the Tour Plan (2026-11-30)

- **Fields.** `GET /planning/monthly` and `/:id` carry `leaveDays: [{ date, leaveId, leaveType, status }]` for the month; the sync snapshot carries `planning.planLeaveDays` for this and next month. `status` is `WAITING` (with the manager) or `APPROVED` (manager-approved or approved). Rejected and withdrawn leaves are not listed. Only the leave's counted days appear (not weekly offs or holidays inside it). A separate list from `offDays`, so an older app never calls a leave day "Weekly off".
- **Screen.** Every leave day reads "Leave · Casual" ("· waiting" while `WAITING`), past days too. From today on it can't be planned and is left out of the save.
- **Asking from a day.** For today or a later day, the day sheet's Working type list has **Leave**. It shows Leave type (with days left), Last day (the first is the tapped day), Reason and "Send leave request", and calls the ordinary `POST /hr/leaves`. It is **not** a `workingType` of the plan. When the plan itself can't change (waiting, approved, deadline passed), tapping such a day offers only this. Not on "Fill all days". Needs the internet; proof is added on the Leave screen.
- **Picking dates.** A calendar, not arrows: tap the first day, then the last (one tap = one day). In the Tour Plan sheet the tapped day starts selected and the range runs from today to the **end of that month**; the Leave screen uses the same calendar with no month limit. Days already on leave can't be picked or jumped over; weekly offs and holidays may sit inside a range and aren't counted.
- **Tapping a leave day** says why it is locked: "Approved leave (Casual). This day can't be changed." or "Leave waiting for approval. Withdraw it on the Leave screen to plan this day." The same lock covers a manager's Daily Plan edit and the doctor list.
- **Refusals** (`400`, `reason: "LEAVE"`): saving, amending or submitting an entry on a leave day from today on (`entries.N.planDate`) or a trip running over one (`entries.N.returnDate`); saving or submitting a Daily Plan on a leave day (`planDate`).
- **Asking for leave** is refused (`409`) over a day with a sent Daily Plan (`reason: "DAILY_PLAN_SENT"`) or a daily report (`"REPORTED"`).
- **When the manager approves the leave,** its days from today on are taken off the Tour Plan, a trip into them returns the day before, and untouched Daily Plans for them are removed. It shows in `amendments` ("Leave approved: its days were taken off the plan."). If one of those Daily Plans was sent or changed by hand, the approval is refused (`409`, `PLAN_DAY_IN_USE`).
