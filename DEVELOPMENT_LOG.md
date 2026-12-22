# KowoPe development log

## 2026-12-22 13:19 EST — Shell script inventory

- **Request:** Explain why the project contains Bash files.
- **Investigation and verification:** Searched the project for shell-script extensions and Bash/sh shebangs, excluding dependencies and generated output; none were found. A shallow dependency search found `node_modules/better-sqlite3/deps/download.sh`, a dependency-maintainer script for preparing SQLite source. The project's `scripts/` directory instead contains JavaScript database initialization and migration helpers. No scripts were executed.
- **Impact:** Only this log was updated. No database, migration, application code, or deployment was changed. The dependency search was limited in depth and is not a complete inventory of all installed packages.

## 2026-12-22 13:15 EST — Remove prepared Mailjet repair tool

- **Request:** Remove the local repair tool the assistant prepared after the user reported correcting the sender-name configuration directly. The user's correction replaced malformed quotation marks in the stored configuration; it was not the tool being removed.
- **Files:** Removed `scripts/repair-mailjet-sender-name.js`, `server/services/mailjet-config-repair.js`, and the repair-only `tests/mailjet-config-repair.test.js`. Retained the application sender service and its separate test. Updated this log.
- **Purpose of removed files:** The assistant had prepared the script and helper to make a targeted correction to the malformed configuration. They were not used to apply the user's correction.
- **Verification:** `npm test` passed all 39 remaining tests. Source search found no remaining references to the removed repair files outside this historical log. Tests ran on Node 25.8.1 rather than the declared Node 22.x range.
- **Data and deployment:** Removing the local files did not change or undo the user's configuration correction. No database, migration, application behavior, or deployment was changed by this removal. The user's reported correction was not independently verified.

## 2026-12-22 — Mailjet repair-file dependency check (EST)

- **Request:** User reported fixing the sender-name configuration and plans to remove the one-off repair files and sender test.
- **Investigation:** `scripts/repair-mailjet-sender-name.js` and `tests/mailjet-config-repair.test.js` import `server/services/mailjet-config-repair.js`. The application imports the separate `server/services/platform-email-sender.js`, whose existing behavior is covered by `tests/platform-email-sender.test.js`.
- **Verification and impact:** Dependency references were checked by source search. No application code, tests, database configuration, migration, or deployment was changed; the user's reported configuration fix was not independently verified. Only this log was updated.

## 2026-12-22 13:05 EST — Invoice register investigation

- **Request:** Explain the invoice register query and why it could show one row when three invoices are sent and unpaid.
- **Findings:** The local query selects scoped invoices through the as-of date and totals payments through that date. Additional application filtering removes invoices that do not meet as-of lifecycle rules, then the register restricts rows to invoices whose issue date (or creation date if missing) falls in the selected From–To period. The default period starts on the first day of the current month. Aging and outstanding totals use eligible invoices through the as-of date regardless of that period. The register is not restricted to unpaid invoices.
- **Files examined:** `server/services/reporting.js`, `server/index.js`, `server/services/access-scope.js`, `src/pages/reports.tsx`, and related tests. Only this log was changed.
- **Verification and limits:** Based on working-tree code inspection; no database records, report filter values, deployed revision, or live report were inspected. The date period is a possible explanation, not a confirmed cause for the user's specific invoices. Account/organization scope, business/client filters and lifecycle dates can also exclude rows.
- **Data and deployment:** No migration, database write, or deployment was performed. No application behavior changed in this investigation.

## 2026-12-22 13:01 EST — Reporting and receivables corrections

- **Request:** Address the five findings in the order 2, 1, 4, 3, 5, preserve existing functionality, and verify the changes.
- **Changes:** (2) Monetary totals and balances use integer minor units to avoid floating-point residue. (1) As-of receivables account for recorded send dates, void dates and payments; the page displays warnings where available lifecycle history cannot establish the earlier state. (4) The recurring forecast applies business and client filters and displays schedule status. (3) Missing or invalid due dates have a separate aging bucket and clear register label; recorded overpayments are shown separately. (5) Invoice, voided-invoice and payment CSVs are exported independently, and text cells that could be interpreted as spreadsheet formulas are escaped. Currencies remain separate and aging remains as-of, independent of the period filter.
- **Files:** `server/index.js`, `server/services/reporting.js`, `src/pages/reports.tsx`, `src/modules/reportCsv.ts`, `src/global.css`, `tests/reporting.test.js`, `tests/report-csv.test.js`, `tests/voided-report-ui.test.js`, and this log. The prior voided-invoice work is included in the working tree.
- **Verification:** `npm test` passed 41 tests, including isolated SQLite scope and lifecycle queries, payment cutoffs, precision, aging boundaries and undated balances, overpayments, recurring filters, CSV escaping and exports, and rendered report UI. `npm run typecheck` and a Vite production build to a temporary directory passed; `git diff --check` passed. An isolated browser preview using synthetic API responses showed the reporting sections and controls at a mobile-sized viewport; it exposed a missing-date label issue, which was corrected and covered by a rendered UI test. These checks ran on Node 25.8.1; the project declares Node 22.x.
- **Data, deployment and limits:** No schema migration, production database write, actual email, or deployment was performed. PostgreSQL was not integration-tested; the query tests used SQLite. Send timestamps can be overwritten on resend and status-change history is incomplete, so historical reports cannot always reconstruct earlier states; warnings identify detectable uncertainty, not every possible case. Overpayments are reported as recorded and do not establish whether refunds or credits occurred. Reporting uses the app's two-decimal currency convention; currencies requiring other precision need separate support. Production behavior remains unverified until deployment and an appropriate non-production end-to-end check.

## 2026-12-21 — Reporting and receivables-aging review (America/Vancouver)

- **Request:** Review the reporting page, especially the accuracy of receivables aging, and identify further improvements.
- **Scope:** Read the current working-tree report UI, receivables calculation, report queries, payment actions and existing tests. No production data, deployment or app code was changed for this review.
- **Verified behavior:** Synthetic checks placed 0, 1, 30, 31, 60, 61, 90 and 91 days overdue in the expected buckets. Payments recorded through the as-of date reduce the balance, and currencies remain separate.
- **Findings:** Historical as-of reports use current invoice status rather than reconstructing issuance and void events. Floating-point subtraction can leave a tiny positive balance for a fully paid invoice. Missing due dates are silently classified as current. Overpayments are clamped to zero outstanding without a credit indication. The recurring forecast does not apply the report's business/client filters and displays schedules without their status. The CSV exports only the invoice register; spreadsheet formula-like text is not neutralized.
- **Verification limits:** The review used code inspection and synthetic in-process calculations. It did not audit actual production records or verify the deployed commit. Existing reporting changes in the working tree were considered, including the preceding voided-invoice work.
- **Follow-up:** Agree on the historical as-of and overdue policies before changing financial logic; add precise money, boundary, lifecycle and reconciliation tests. No implementation or production change was made as part of this review.

## 2026-12-21 — Voided invoices in Reports (America/Vancouver)

- **Request:** Show voided invoices in the Reports page's existing Voided invoices section.
- **Findings:** Reports reused cached results after navigation, and the audit list compared the UTC/database void date with the viewer's local report dates. An evening void could therefore fall on the following UTC date and be omitted. Separately, the receivables query could include a voided invoice marked as historical in financial totals.
- **Changes:** Reports reloads when reopened and sends the viewer's time zone. The audit list applies the selected date range to the void timestamp in that time zone, including daylight-saving transitions, while retaining account, organization, business, client and platform scopes. Voided invoices without a recorded void date are shown and labeled as undated instead of being silently omitted. Voided invoices are excluded from receivables, including historical ones. The section explains that the selected dates refer to the void date.
- **Files:** `server/index.js`, `server/services/reporting.js`, `src/pages/reports.tsx`, `tests/reporting.test.js`, and `tests/voided-report-ui.test.js`.
- **Verification:** `npm test` passed 30 tests, including isolated SQLite scope, date-boundary, DST and undated-record checks, exclusion from totals, and server-rendered UI and report-request tests. `npm run typecheck` and a production Vite build passed. Tests used Node 25.8.1; the project's declared Node range remains 22.x. A live browser/API test and PostgreSQL integration test were not completed.
- **Data and deployment:** No database migration, production database write, or deployment was performed. Undated records are included regardless of the selected period because their actual void date cannot be inferred safely. The changed code must be deployed before production reflects it.

This log records changes and investigations that may affect existing behavior.
It supplements Git history; it does not establish what is deployed or the
current state of production unless that is explicitly verified.

For each meaningful change, record the date and time zone, request and scope,
changed files, behavior before and after, data or migration impact, checks and
their results, deployment status, risks, and any outstanding decisions. Record
what was actually tested; distinguish an untested item from a passed check. Do
not include passwords, API keys, tokens, private customer data, or raw
integration configuration. Do not record a production change as completed
without evidence.

## Context from the December 4, 2026 discussion

The conversation supplied the dates below. The entries are reconstructed from
that discussion and the local Git history, not from a deployment audit.

### Platform email sender names

- **Request:** Account verification and password-reset messages should use the
  platform sender name from integration configuration. Business messages
  should continue using the business-specific sender-name template.
- **Change:** For `email_verification` and `password_reset`, the sender helper
  uses `senderName` from the selected integration configuration; a missing,
  blank, or unresolved name falls back to the sender email address. It does
  not hard-code the platform name. The existing invoice sender-name path is
  separate.
- **Files:** `server/index.js`, `server/services/platform-email-sender.js`, and
  `tests/platform-email-sender.test.js`.
- **Verification recorded in the conversation:** The test suite reported 22
  passing tests, including sender-name tests, and TypeScript typecheck passed.
  No actual email was sent as part of those tests. These checks have not been
  rerun solely for this documentation entry.
- **Git evidence:** Local commit `f1430bb` includes those three files, plus
  changes to `README.md` and `src/pages/login.tsx`. Its Git author timestamp is
  2026-12-20 12:15:46 -05:00; the conversation context and commit timestamp
  therefore must not be treated as the same date. The production deployment
  commit was not established during the investigation.
- **Data impact:** No production database change or deployment was recorded as
  part of the sender-name implementation.

### Invoice sending: malformed integration configuration

- **Symptom:** Invoice sending raised a JSON parsing error at the integration
  configuration read in `server/index.js`. The failure occurs before the
  invoice email is sent.
- **Evidence:** A read-only check during the later investigation found that the
  connected Mailjet configuration was invalid JSON at position 179. A second
  read-only check found curly quote characters in the `senderName` field where
  JSON requires straight double quotes. Configuration values and credentials
  were not printed in the investigation.
- **Relationship to sender-name change:** The failing invoice path parses
  `integrations.config_json`; the platform sender-name helper handles the two
  account templates. The malformed stored configuration is a separate issue.
- **Status:** A correction was proposed, but no production configuration write
  was recorded during the investigation. The current production state and a
  successful invoice send have not been reverified in this log.
- **Safe follow-up:** Correct the malformed field through the supported
  integration settings or, with explicit approval and a backup, make a
  targeted production correction that preserves the other configuration fields
  and their storage protection. Validate the complete JSON and verify the
  intended sender without exposing credentials. Do not silently substitute an
  empty configuration or send a real invoice as a test.

### Local module-loading investigation

- **Observed:** Local Node reported a missing `nodemailer` module and later an
  `ECANCELED` read while loading a module. The application was run with Node
  25.8.1, while `package.json` specifies `>=22.22.0 <23.0.0`.
- **Action:** The local `nodemailer` installation was replaced with the same
  version from the npm cache, preserving the prior copy temporarily. A later
  check found the newly added sender module marked dataless; it became locally
  available after being read. Both modules subsequently imported successfully.
  The canceled-read stack did not identify the file, so its exact cause was not
  proven.
- **Risk:** The project lives under Documents, where a file provider may manage
  local availability. Use the supported Node version and ensure project files
  are available locally before running the server. `README.md` currently says
  Node 20.19+, which conflicts with `package.json` and needs a separate review.
- **Data impact:** The failing local watch process was stopped before the
  dependency repair. No server was restarted against production for that check.

## Earlier related context

- Local commit `ca2a186` contains the guided onboarding and organization-page
  changes discussed before the sender-name work. Its Git author timestamp is
  2026-12-03 18:40:49 -07:00. Consult the commit for the full file list rather
  than assuming that all changes were deployed.
- The onboarding changes include SQLite migrations 46 and 47 and PostgreSQL
  migrations 14 and 15. A past read-only production check observed PostgreSQL
  migration versions 1–13; this is historical evidence, not a statement of the
  current schema. Check the target and migration status before any deployment;
  do not apply production migrations without explicit authorization.
- Local tests used temporary SQLite databases under `/private/tmp` and separate
  test ports. Those databases are disposable and are not the online database.
  Starting a local server with the usual API port can make the frontend display
  the test database, so identify the database and port before testing.
