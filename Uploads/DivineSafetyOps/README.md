# Divine SafetyOps

Divine SafetyOps is a connected safety-operations workspace for manufacturing and field teams. It keeps reporting, corrective actions, inspections, training, compliance work, controlled documents, incidents, equipment, emergency planning, and supporting evidence in one place.

## What the application supports

- Hazard, near-miss, injury, illness, equipment, chemical, PPE, environmental, and retaliation reporting.
- Corrective-action ownership, evidence, verification, reinspection, and recurrence tracking.
- Repeatable inspections and field evidence capture.
- Incident investigation and OSHA recordkeeping exports.
- Training programs that employees take on one page: files that have to be read to the end, videos that have to be watched in full, and auto-graded quizzes, with revision history, required training by job type, location, or equipment, QR sign-in for employees without a login, progress tracking, and timestamped certificates.
- One employee list with reporting lines, departments, job types, last days, logins or invitations, and a read-only way for administrators to view the app as someone else.
- Employee sync from HR platforms (BambooHR, Rippling, HiBob, Okta, Microsoft Entra ID, or any system with a report address) and from shared spreadsheets (SharePoint, OneDrive, Google Drive, Dropbox, or a link).
- Role rules that give imported employees their role in the app from their job type, department, location, or who reports to them.
- CSV and Excel import for employees, equipment, departments, and job types, with column matching that is remembered, a review of employees who cannot be matched for certain before or after the import, and a history of every import and sync with a rollback.
- External certifications, controlled documents, acknowledgments, and periodic review.
- Compliance applicability, recurring requirements, and evidence-backed verification.
- Equipment lifecycle, operator authorization, inspection, maintenance, and QR lookup.
- Chemical inventory and SDS management.
- JSA/JHA, permit-to-work, emergency planning, contractor/visitor, environmental, and DOT workflows.
- Dashboards, analytics, audit history, notifications, offline-safe field workflows, and role/facility access controls.
- Optional integration workflows for identity, collaboration, maintenance, webhooks, and OSHA ITA when the required external accounts and credentials are configured.

## Demo / pilot deployment

The convention-ready demo build uses Cloudflare Workers, D1, and Workers KV so the complete core application can be validated without enabling R2. The deployment script creates an isolated Divine SafetyOps demo environment, applies all database migrations, configures stable security secrets, creates a demonstration workspace, validates all authenticated page APIs, verifies evidence upload/download, and performs a browser-render check.

The customer-facing Worker is intended to be deployed as:

`https://divine-safetyops.darryckwork.workers.dev`

## Customer-facing navigation

Divine SafetyOps is job-first: the always-visible navigation is Home, Safety Work, People & Training (My training for employees), and Programs, with Settings below. The Safety Assistant is a floating button. A global **+ New** menu and actionable empty states provide direct next steps without requiring users to understand the underlying module structure.

## Verification

Requires Node.js 22.13.0 or newer. The tests and HTTP smoke check use the built-in `node:sqlite` module, which needs no `--experimental-sqlite` flag from 22.13.0 onward (and returns incorrect empty-row results before 22.6.0).

Run:

```text
npm run verify:full
```

The verification suite checks JavaScript syntax, customer-facing page purpose/copy, PWA/offline behavior, integrations, regulatory data, operations, accessibility, security, release integrity, implementation/onboarding workflows, automated tests, route reachability, HTTP page APIs, load smoke, and dependency vulnerabilities.

## External acceptance boundary

The core application can be demonstrated without third-party credentials. External email delivery, enterprise SSO/directory sync, Teams, Slack, CMMS, OSHA ITA submission, SMS/push, independent penetration testing, legal/privacy review, regulatory review, and physical-device acceptance require their real external systems or reviewers before they should be represented as accepted for a customer production launch.

Divine SafetyOps is a product of Divine Automation.
