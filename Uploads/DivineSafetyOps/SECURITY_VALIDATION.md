# Security Validation — Safety Platform 1.0

## Automated evidence included in this package

The package can verify locally:

- complete JavaScript syntax checks;
- all application regression tests;
- cross-tenant denial tests on production-operations records;
- fail-closed production readiness for missing critical secrets;
- request correlation and API no-store headers;
- security-header presence;
- PWA/offline checks;
- enterprise-integration checks;
- regulatory-library checks;
- static accessibility shell checks;
- in-process load smoke;
- package/dependency audit when npm registry access is available.

## Required external evidence before a production-security signoff

These cannot be truthfully replaced by unit tests:

- independent penetration test against the deployed production-equivalent environment;
- authenticated authorization/IDOR testing across representative endpoints and roles;
- Cloudflare/DNS/TLS configuration review;
- real D1/R2 backup and recovery exercise;
- browser/device testing on the supported matrix;
- keyboard, screen-reader, zoom/reflow, contrast, error-identification, and focus-order review;
- real integration-provider secret and least-privilege review;
- data-privacy/legal review appropriate to stored incident/employee information.

Record completed evidence through `/api/security/operations/validations`; do not mark a validation PASS without retained evidence.

## Tenant isolation adversarial model

Tests should include:

- valid user from tenant B using tenant A entity IDs;
- tenant B sending tenant A's `x-organization-id`;
- facility-limited users requesting an out-of-scope facility;
- attachment/object retrieval using foreign IDs;
- admin-only actions from non-admin roles;
- offline replay IDs crossing tenant/user boundaries;
- integration/outbox/CMMS identifiers crossing tenants;
- public QR/reporting tokens against unrelated organizations.

The included v26 regression specifically exercises foreign operational-incident IDs and forged organization headers in addition to the tenant-isolation tests already present in earlier phases.
