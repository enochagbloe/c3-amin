# C3 Church budget manager

A full-stack Next.js app for church budgets, income, expense approvals, organizations, and chat history. All persistent data uses PostgreSQL through Prisma. MongoDB is no longer required.

## Local setup

Use Node.js 22, run `npm ci`, and create a git-ignored `.env` with:

```
DATABASE_URL=postgresql://USER:PASSWORD@HOST-pooler/DATABASE?sslmode=require
DIRECT_URL=postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require
AUTH_SECRET=GENERATE_A_RANDOM_SECRET
AUTH_URL=http://localhost:3000
AUTH_TRUST_HOST=true
```

Run `npm run db:deploy`, then `npm run dev`. Create your account at `/sign-up`. A new database starts empty; old MongoDB accounts and chat history are not automatically imported.

`OPEN_AI_KEYS` is optional and must contain an OpenRouter API key for AI requests. Without it, AI endpoints return 503; the budget features remain available. Never commit credentials.

## Render + Neon

Create a Render Node web service from this repository, branch `main`:

- Build: `npm ci --include=dev && npm run build`
- Start: `npm run db:deploy && npm start -- --hostname 0.0.0.0 --port $PORT`
- Health check: `/api/health`
- Environment: `NODE_VERSION=22`, `AUTH_URL` set to the Render public URL, and the variables listed above. Use the pooled Neon connection for `DATABASE_URL` and the direct connection for `DIRECT_URL`.

The deployment uses a separate Neon project named `c3-budget`. Existing databases are not modified. The deployment runs versioned Prisma migrations, never `db push` or a reset.

## Verification

`npm run build` checks the production build. `npm run test:db` verifies PostgreSQL account/user relationships, password hashing, organization membership, expense approval, income, and chat cascading deletes inside a transaction that is rolled back. It requires a configured `.env`.

## Organization budget requests

Open an organization and choose **Budget requests**. The dashboard also has **Request budget** and **Request history** buttons. This workflow is only available inside an organization.

The organization owner sets the **Budget approval settings** on the organization Settings page: a master approver (the owner by default), an optional different second approver, and a separate cash officer. The second-approval switch defaults off for new requests; turning it on requires two different approvers. Saving a mode change applies to pending requests too. They return to the master/first approver for a fresh decision, preserving prior events as history. Completed requests retain their original approvals. Members submit a title, purpose, amount, currency, and optional needed-by date. They cannot choose or override approvers.

One-stage requests progress from `PENDING_MAIN` to `APPROVED`; two-stage requests progress through `PENDING_SECOND`. Either approver can reject at their own stage with a reason. Final decisions cannot be changed. The requester, organization owner, and assigned approvers can read the request and its decision history; other members, including unassigned admins, cannot. Requests are kept separate from shared expense tables. Approval authorizes the budget; it does not record a payment or expenditure.

Approvers work from **Needs my approval**; the pastor receives the request there only after the first approval. **Oversight** shows everything the current user may see, and **My requests** preserves the member’s request history. In two-stage mode an assigned reviewer may give first approval to their own request; final approval, including single-stage master approval, cannot be given by the requester. The owner can assign another approver in settings if necessary. Settings changes reroute unfinished stages and add an audit event, preserving completed decisions.

Endpoints (authenticated organization membership required):

- `GET/POST /api/organizations/:id/budget-requests` — scoped history / submit a request.
- `GET /api/organizations/:id/budget-requests/:requestId` — private details and history.
- `POST /api/organizations/:id/budget-requests/:requestId/decision` — `{ decision: "APPROVED" | "REJECTED", comment?: string }`.
- `GET/PUT /api/organizations/:id/budget-approval-settings` — read route / owner-only assignment `{ reviewerId, pastorId, twoStageApproval, cashOfficerId }`.

Run workflow tests against an isolated Neon branch and a local server using that branch: `node --env-file=.env.budget-test scripts/budget-requests-smoke.cjs`. The test creates and deletes its own fixture organizations and users. Never point the test at a server using a different database. It checks automatic routing, private access, owner permissions, sequential approvals, race conditions, rejection, self-approval, reassignment and audit history.

## Team invitations and member permissions

The organization owner opens **Settings → Team** to invite members by email, inspect pending invitations, resend or revoke links, check delivery, and remove members. New invitations always grant the restricted `MEMBER` role after acceptance; requesting a different role in the invitation payload cannot elevate access.

Owners can choose **Settings → Team → Share a link**, enter the intended member's email, and copy a private invitation URL. This works without Resend or a verified sender domain and sends no email. The recipient signs in or creates an account using that email and accepts the invitation. Links expire after seven days and grant only `MEMBER` access. **Create new link** replaces a pending invitation's previous link; revocation disables it. Only token hashes are stored; raw links are returned to the owner once on creation and never in invitation listings.

Configure Resend on the server, never in the UI. Add `RESEND_API_KEY` and `RESEND_FROM_EMAIL` to your gitignored `.env` for local development and to the Render service environment for production, then restart/redeploy. The sender must be an email address on your verified Resend domain. See `.env.example` for placeholders. Keys are server-only and are never returned by the API. Existing database email settings are no longer used, and the API no longer accepts key updates. `SENT` means Resend accepted the email; **Check delivery** retrieves the latest provider event (requires email read permission).

Invitation links expire after seven days, store only a token hash, and must be accepted while signed in with the invited email. Opening the link never consumes it. Reissuing an invitation invalidates the previous link, and revocation immediately prevents acceptance. Existing accounts sign in; new users sign up and return to the invitation. Membership is not granted just because an email was sent.

| Organization role | Available access |
| --- | --- |
| Owner | Team management, approval assignments, all budget requests, organization finance and settings |
| Admin | Organization finance and their permitted budget requests; no team or email setup |
| Member / Viewer | Personal settings and their own budget requests |
| Assigned reviewer / pastor | Adds assigned budget visibility and the applicable approval stage; does not grant finance access |

Members are redirected to their organization dashboard on normal sign-in and cannot access the old finance navigation through the personal workspace. Organization finance pages, income/expense endpoints, financial AI, organization detail data, roster access, and financial server actions enforce permissions independently of the navigation. Workspace listings omit financial records for restricted members. Personal finance queries are scoped to their author and never include organization records. Profile updates cannot change email, role, or status through the personal settings API.

The invitation/permission integration test is `scripts/team-smoke.cjs`. Run it only against an isolated database and a local server configured with an explicit test-only Resend adapter. Its Resend responses are simulated and no real email is sent. The production app always calls Resend’s fixed HTTPS API.

To run the invitation checks locally (PowerShell), first build the app and provide a separate `.env.budget-test` pointing to an isolated migrated database. In one terminal:

```powershell
$env:TEAM_TEST_OUTBOX = Join-Path $env:TEMP 'c3-team-test-outbox.jsonl'
node --env-file=.env.budget-test --require ./scripts/testing/resend-preload.cjs node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3000
```

In another terminal, set the same `TEAM_TEST_OUTBOX` path and run `node --env-file=.env.budget-test scripts/team-smoke.cjs`. The preloader only runs when explicitly supplied to Node; production startup does not load it. It intercepts Resend calls for isolated tests and captures test email payloads locally.

The owner may assign any active organization member as reviewer and change that assignment in Settings → Organization. In two-stage mode reviewers may forward their own requests to the final approver. Final self-approval remains forbidden in both modes.

## Cash handover and confirmed expenses

Final approval does not create an expense. Only the current assigned cash officer can access **Private → Cash processing**, create or print bank payout authorizations, record collection, and record individual handovers. Owner/admin/approver status does not bypass this permission. Reassigning the officer immediately revokes the previous officer's workspace, bank details, print access and cash-only notifications.

Payout sheets snapshot each approved recipient, amount, currency and approval evidence. Requests cannot appear on multiple sheets. Totals remain separate by currency. The officer records actual bank collection with a required bank reference, then records each recipient's handover:

1. `NOT_RELEASED`: approved and awaiting bank processing.
2. `WITH_REVIEWER`: bank collection recorded; the historical enum name now represents the assigned cash officer.
3. `AWAITING_RECEIPT`: handover recorded; the recipient must confirm receipt.
4. `RECEIVED`: exactly one approved organization expense is created with the amount, currency, date and organization owner.

Collection uses `POST /api/organizations/:id/cash-flow/batches/:batchId`. Member handover and confirmation use `POST /api/organizations/:id/budget-requests/:requestId/cash` with `HAND_OVER` or `CONFIRM_RECEIPT`. Requesters can confirm only their own receipts; cash officers cannot confirm for them. Amounts and recipients come from approved database records. Serializable transactions and unique expense links prevent duplicate expenses. The app records collection evidence; it does not initiate bank transfers.

External applicants follow the same approval and payout process without becoming members. After handover, the application emails a private 30-day, single-use receipt confirmation link using the configured Resend sender. Only its hash is stored. Failed delivery is visible to the officer and can be retried after sender setup; no expense is created until recipient confirmation. Bank references are visible only to the cash officer. Raw external receipt links are delivered only to the recipient's email and never returned through the officer's API. Repeated confirmation is idempotent.

Dashboard activity and notifications refresh on focus and every 30 seconds. Ordinary private reads share a short-lived in-memory cache scoped by account, organization and permissions; mutations invalidate it. Cash workspace and bank sheets always load fresh. No financial responses or reset links are persisted in browser storage or shared server caches. Notifications target only the relevant participants; cash-only notices are visible only to the current officer.

Run `node --env-file=.env.budget-test scripts/cash-processing-smoke.cjs` against a matching isolated local production server. Local external-receipt tests require the explicit test-only Resend preloader and send no real email. With a remote URL argument, the test skips email handover entirely. Run `node --env-file=.env.budget-test scripts/approval-mode-smoke.cjs` for the stale second-assignment and pending-request regression. Coverage includes one/two-stage switching, pending mode changes, owner/admin/approver denial, payout sheets, currency totals, collection ordering, reassignment revocation and exactly-once receipt expenses.

## Organization workspace, activity and release notes

The organization sidebar is independent from the personal workspace. It can collapse to an icon rail or resize by dragging its edge; keyboard Left/Right/Home/End on the separator also works. Expanded desktop width stays between 220px and 45% of the viewport. Width and collapse preferences are saved per organization and member. The organization/account switcher is fixed at the bottom. Events and Meetings are Coming soon placeholders. Recents store each member’s visited organization pages; the API re-checks finance roles and private-request visibility before returning titles. Private shortcuts appear only for owners and assigned reviewers/pastors.

The notification bell opens a right-side organization drawer with Activity and What’s new. Activity shows actor names, time, read state and pagination. New requests notify the owner and assigned reviewer. Approval, cash and reassignment events go to the relevant participants and owner. Invitation links, delivery checks/failures, accepted invitations, revocations, member changes and finance/settings actions notify owners; joining members and role-change targets receive their own relevant notices. Owner-only activity is hidden if an owner later loses that role. Invitation expiry is detected when an owner’s activity feed is checked (including the 30-second polling refresh) and notified once. Unrelated members never receive other people’s private requests or team/finance activity. System-generated expiry notices identify System as actor.

Add every user-facing organization improvement to `lib/organizations/releases.ts` with a new stable ID. The right drawer presents those release cards one at a time. Read progress is stored by organization and member in `OrganizationUpdateRead`; updating one organization does not mark another organization’s feed as read. Repository `AGENTS.md` records the release-note requirement for future work.

## Password recovery

Sign-in now links to `/forgot-password`. Reset requests have the same public response for known, unknown, inactive, throttled and failed-delivery addresses. Account lookup and email delivery run after that generic response. Requests are limited to once per minute and three per hour per email, with an HMAC-derived throttle key. Only hashes of 256-bit reset tokens are stored; links expire in 30 minutes, replacement invalidates prior links, and successful consumption is atomic and single-use. Passwords are bcrypt-hashed with cost 12, and resetting increments `User.sessionVersion` to invalidate earlier JWT sessions. Existing sessions remain valid on initial deployment until their account’s password is reset or account becomes inactive.

Reset links use `/reset-password#token=...` so the raw token is not sent in server access-log URLs. The recovery page suppresses referrers and indexing. Passwords must meet the existing composition rules, be at least 8 characters and fit bcrypt’s 72-byte limit. Delivery uses the server’s existing `RESEND_API_KEY`, `RESEND_FROM_EMAIL` and `AUTH_URL`; Resend’s test sender still only delivers to the account’s allowed test address. A verified sender domain is needed to recover arbitrary members by email.

Validation: `scripts/password-reset-smoke.cjs` uses the explicit local fake Resend adapter and checks email content, generic responses, expiry, rotation, rate limits, inactive users, single-use consumption, concurrency and session revocation. Its optional remote URL mode seeds disposable tokens and sends no real email. `scripts/organization-activity-smoke.cjs` checks actors, recipients, invitations, owner-only data, Recents visibility and organization/member-isolated update progress. Use an isolated database with the matching local server; all scripts clean up their own fixtures.


### External budget portals

The assigned first reviewer can open **Private → External budgets** and create a shareable link. If no reviewer has been assigned, the owner is the default first reviewer; two-stage mode additionally requires a separate final approver. Each link expires exactly seven days after creation and can be closed early. The owner can close links but cannot create one while someone else is the first reviewer.

Public applicants provide their name, email, department, expected date and up to 20 budget items with amounts and reasons. They do not become users or organization members. Applicant identity and email are unverified. Only the owner and assigned approvers can read submissions. The configured one- or two-stage approval route, targeted notifications, approval counts and owner-managed reassignment apply. A final approver cannot decide a request using their own email. Final approval makes the application available to the cash officer; only recipient confirmation creates its expense.

Link secrets are shown once and only hashes are stored. Server-side controls include fixed expiry, revocation, automatic closure after a reviewer change, strict validation, same-origin submission checks, retry idempotency, three submissions per email per link per hour, a 200-submission link cap, and at most five active links for the current reviewer. Submitting or approving an application sends no email. The later cash handover sends its private receipt-confirmation email.

Run isolated external-flow checks with `node --env-file=.env.budget-test scripts/external-budgets-smoke.cjs http://localhost:3000` against a matching local server. The script creates and removes its own disposable fixtures and sends no email.

## Password recovery without email

In **Settings → Team**, an authenticated organization owner can select **Password reset link** beside a member, confirm, and copy a private link to share directly with that person. Owners can also create their own link while signed in. Another owner account cannot be recovered through this organization action. The public forgot-password page explains how to ask the owner; it never exposes recovery secrets to anonymous visitors.

No email is sent for copied links. Links expire after 30 minutes, replace previous links, work once, and revoke previous sessions when the new password is saved. Only token hashes are stored; raw links appear once in memory and are never listed, cached, persisted in browser storage or included in notifications. Creating a link is rate-limited and creates an actor-attributed security notice for the requester and target. Share it privately only after verifying the intended member. A signed-out owner still needs their existing email recovery or another verified recovery channel.

To reproduce the local cash email checks, set `TEAM_TEST_OUTBOX` to the same absolute temporary JSONL file path in both terminals. In the server terminal set dummy `RESEND_API_KEY=re_local_mock` and `RESEND_FROM_EMAIL=cash-test@example.invalid`, then run `node --env-file=.env.budget-test --require ./scripts/testing/resend-preload.cjs node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3000`. This explicitly loaded adapter captures email locally. Run the cash smoke script from the other terminal. Never use this adapter in production. Run `node --env-file=.env.budget-test scripts/member-reset-link-smoke.cjs` for copied-link authorization and password/session checks, and `node scripts/private-cache-smoke.cjs` for cache isolation and invalidation.

## Paid expense Excel reports

**Expenses → Paid expense report → Export paid Excel** uses cashier-recorded handover dates, with inclusive date-range and Sunday–Saturday weekly filters. Approved-but-unpaid budgets and bank collection alone are excluded. Member and external budgets are included only after handover. Requester receipt confirmation remains a separate step and creates the ordinary expense ledger entry exactly once; it does not duplicate the paid-report row.

The workbook keeps `PCV`, `CODE`, `DATE (MM/DD/YY)`, the blank D column, `NAME`, `CHURCH GENERAL`, `DREAM OFFERING`, `TAKEN FROM OFFERING B4 BANK`, `BANK CHEQUE / DEPOSIT`, `MOMO PAYMENT (GHC) / EXPRESSPAY`, `PURPOSE` and `COMMENTS`. The organization name, PAID label, period and currency appear above the headers. Original budget purposes and amounts are not editable through reporting. Amounts can be split among the five sheet columns, and the sum must equal the full approved payment. Missing details on older payments must be supplied by the cashier before export; voucher codes and comments are optional and never guessed. Currency filters prevent mixed-currency totals. Text is exported as literal text, never executable spreadsheet formulas.

In **Settings → Organization → Paid expense reports**, the owner enables/disables access for the current assigned master approver and cashier. Owner access always remains. These permissions grant the paid-report section of Expenses, not the full finance ledger, income, analytics, or bank-workspace access. Only the current cashier can record or edit report payment details. Membership, active status, assignment and report permissions are checked again on the server. Paid data and downloaded files use private no-store responses; in-memory navigation caches are scoped by report permissions too.

Run `node --env-file=.env.budget-test scripts/paid-expense-reports-smoke.cjs` against a matching isolated local production server. It checks eligibility, exact workbook headers and formulas, date boundaries, currencies, unchanged source data, split validation, metadata backfill, role denials/revocation and the separate receipt-confirmed ledger. No real emails are sent.

## Complete budget lists, editing and owner overview

Members can add up to 50 items to one request, with a name, purpose and amount for each item. The server calculates the total in the selected currency and validates the full list atomically. The cashier still selects or splits the approved total across the church sheet funding-source columns; the paid report includes the original overall purpose and itemised breakdown without guessing a funding source.

**Request details → Edit request** is available only to the requester before a payout sheet exists and before cash processing begins. Add/remove items or change other request details, then save and resubmit. Every saved edit increments the revision, archives the earlier contents, and returns the request to the current first/master approver. Existing approvals and rejections stay in the audit history but do not authorize payment for the edited revision. Stale edits and approvals are rejected. Bank-sheet and paid requests remain locked, including during concurrent editing/payment actions.

Owners see **Organization budget overview** on Expenses: all member and external requests, current pending/approved/rejected/paid counts, separate currency totals, status filters, and details links. It refreshes on focus, on same-browser changes, and every 30 seconds. Approval is kept separate from cashier payment and receipt-confirmed ledger entries. Other roles cannot access the owner overview even if they can export paid reports.

On an isolated matching local server run `node --env-file=.env.budget-test scripts/budget-lists-edit-smoke.cjs` and `node --env-file=.env.budget-test scripts/owner-budget-overview-smoke.cjs`. Run these sequentially to avoid saturating the isolated database connection pool. They cover complete-list totals, snapshots, stale decisions, private editing, payout locks/races, organization-wide owner figures, status filters, currencies and owner-only access. No real emails are sent.
