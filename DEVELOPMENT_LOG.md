# KowoPe development log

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
