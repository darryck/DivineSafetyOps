# Phase Status — v29 Production Launch & Customer Onboarding Pack

Safety Platform package/runtime version: **1.0.2**  
Manufacturer acceptance baseline: **1.0.0**

v29 extends the v28 pilot-deployment evidence pack into a controlled, repeatable production customer launch. It does not reopen broad EHS feature development.

## Added in v29

- `0029_customer_onboarding.sql`.
- Customer onboarding run with server-derived status.
- 17 evidence-backed launch checklist gates.
- AUTO gates sourced from acceptance, release freeze, production deployment, security/restore/tenant-isolation validations, device/offline tests, regulatory review, and privacy/legal review.
- HUMAN gates requiring named ownership and evidence notes; required gates cannot be N/A.
- Dry-run CSV validation for facilities, people, training courses, assets, chemicals, and other datasets.
- SHA-256 source digests and row-level import error history without automatic production insertion.
- Training/handoff session records.
- Manufacturer EHS, manufacturer IT, and Platform Owner approval history.
- Server-enforced go-live action requiring all gates, no blocked imports, required approvals, and typed `GO LIVE` confirmation.
- Consolidated customer handoff JSON export.
- Tenant-isolation coverage for v29 records.

## Automated verification status

A deeper post-package verification was completed against the actual v29 tree. It found and corrected unreachable Pilot Operations/Customer Onboarding empty states, an obsolete Phase 21 database-readiness probe, and stale phase labels. The corrected tree now includes repeatable route and HTTP application-smoke validators. See `FULL_VERIFICATION_REPORT.md`.

Final deterministic verification: **62/62 tests passed**, **146/146 exact routes + 143/143 dynamic routes reached**, **102/102 frontend API literals mapped**, **30/30 migrations applied**, **167 application tables with 0 foreign-key violations**, **8/8 core browser assets + 36/36 authenticated customer page APIs returned HTTP 200**, **500/500 load-smoke requests succeeded**, and `npm audit --omit=dev` reported **0 vulnerabilities**. Migration 0030 adds controlled training-course source materials and verification now requires actual training documentation.

The final packaged tree is verified by the project regression, static package checks, PWA/integration/regulatory/operations/accessibility/security/release checks, v28 pilot-deployment check, and the v29 customer-onboarding check. Exact final command output is stored in `TEST_RESULTS.txt`.

## Not claimed by this package

The ZIP does not claim that a real manufacturer has attended training, approved go-live, completed legal/regulatory review, passed a production restore drill, completed independent penetration testing, or actually launched. Those are external facts and remain evidence-gated.
